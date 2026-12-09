"""Operator history, maintenance planning and matched-condition recovery."""

from collections import defaultdict
from datetime import datetime, timedelta
from functools import lru_cache
from statistics import mean, median
from typing import Annotated, Literal

from fastapi import APIRouter, HTTPException, Query
from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, StringConstraints

from .catalog import EQUIPMENT, SIGNALS
from .learning import CONTEXT_FIELDS, is_plausible
from .simulator import LOCAL_TZ
from .solutions import interventions, rank_tasks
from .exports import EXPORT_KINDS, export_response
from .timeseries import chart_observations
from uuid import uuid4

Source = Literal["synthetic", "reported_unverified"]


class Completion(BaseModel):
    model_config = ConfigDict(extra="forbid")

    action: Annotated[str, StringConstraints(strip_whitespace=True, min_length=4, max_length=300)]
    performed_at: AwareDatetime


class WorkOrderRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    equipment_id: str
    intervention_id: str


class WorkOrderUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    inspection_findings: str = Field(min_length=4, max_length=2000)
    confirmed_fault: str = Field(default="", max_length=500)
    completion_action: str | None = Field(default=None, min_length=4, max_length=500)
    engineering_approved: bool = False


class DemoAction(BaseModel):
    model_config = ConfigDict(extra="forbid")
    equipment_id: str
    kind: Literal["schedule", "completion"]
    at: AwareDatetime
    planned_at: AwareDatetime | None = None
    duration_minutes: int = Field(default=90, ge=15, le=480)
    approved: bool = False
    findings: str = Field(default="Simulated inspection and maintenance", min_length=4, max_length=500)


def select_asset(equipment_id):
    if equipment_id not in EQUIPMENT:
        raise HTTPException(404, "Equipment not found")
    return EQUIPMENT[equipment_id]


def matched_observations(before, after):
    positions = []
    tolerances = (2.0, 12.0, 12.0, 8.0)
    available = set(range(len(before)))
    for second in after:
        right = second["context"]
        mode = right.get("operating_mode")
        if mode not in {"normal", "setback"} or not all(key in right for key in CONTEXT_FIELDS):
            continue
        nearest = None
        for index in sorted(available):
            left = before[index]["context"]
            if left.get("operating_mode") != mode or not all(key in left for key in CONTEXT_FIELDS):
                continue
            differences = [abs(right[key] - left[key]) / tolerance
                           for key, tolerance in zip(CONTEXT_FIELDS, tolerances)]
            cost = sum(differences)
            if max(differences) <= 1 and (nearest is None or cost < nearest[0]):
                nearest = (cost, index)
        if nearest is not None:
            available.remove(nearest[1])
            positions.append((before[nearest[1]], second))
    return positions


def recovery_comparison(asset, record, rows, bank, current_diagnosis):
    service = datetime.fromisoformat(record["performed_at"])
    before = [row for row in rows if datetime.fromisoformat(row["timestamp"]) < service]
    after = [row for row in rows if datetime.fromisoformat(row["timestamp"]) > service]
    # Sample across the period rather than letting rapid, similar packets dominate.
    for segment in (before, after):
        if len(segment) > 144:
            segment[:] = segment[::max(1, len(segment) // 144)]
    pairs = matched_observations(before, after)
    if len(pairs) < 3:
        return {"status": "awaiting_comparable_data", "pair_count": len(pairs), "measurements": [],
                "energy_change_kwh": None, "observed_hours": None}
    measurement_rows = []
    energy_change = None
    hours = None
    for name, unit in SIGNALS[asset].items():
        model = bank.get((asset, name))
        if model is None and name != "power_draw":
            continue
        readings = [(old, new) for old, new in pairs if all(
            is_plausible(item["measurements"].get(name), unit) for item in (old, new))]
        if len(readings) < 3:
            continue
        old_mean = mean(old["measurements"][name] for old, _ in readings)
        new_mean = mean(new["measurements"][name] for _, new in readings)
        deviation = None
        if model:
            deviation = median(abs(new["measurements"][name] - model.predict(new)) / model.residual_band
                               for _, new in readings)
        if name == "power_draw":
            hours = sum(min(old["interval_seconds"], new["interval_seconds"]) for old, new in readings) / 3600
            energy_change = round(sum(
                (old["measurements"][name] - new["measurements"][name])
                * min(old["interval_seconds"], new["interval_seconds"]) / 3600 for old, new in readings
            ), 3)
        measurement_rows.append({"signal_id": name, "unit": unit, "before": round(old_mean, 3),
                                 "after": round(new_mean, 3), "pairs": len(readings),
                                 "after_residual_bands": round(deviation, 2) if deviation is not None else None})
    validated = [row for row in measurement_rows if row["after_residual_bands"] is not None]
    excluded = current_diagnosis["fault_category"] in {"sensor_error", "connectivity_interruption",
                                                        "insufficient_evidence"}
    abnormal = any(item["after_residual_bands"] >= 1.5 for item in validated)
    status = ("awaiting_comparable_data" if len(validated) < 2 or excluded else
              "persistent_abnormalities" if abnormal or current_diagnosis["stage"] != "Healthy" else
              "within_expected_bands")
    # Require a sustained post-service period and all recent modeled signals inside
    # the screening bands. Sparse or intermittent normal readings cannot verify recovery.
    recent = after[-6:]
    span = (datetime.fromisoformat(recent[-1]["timestamp"]) -
            datetime.fromisoformat(recent[0]["timestamp"])).total_seconds() if recent else 0
    sustained = len(recent) >= 6 and span >= 3600
    for row in recent:
        for name, unit in SIGNALS[asset].items():
            model = bank.get((asset, name))
            if model is not None:
                value = row["measurements"].get(name)
                if not is_plausible(value, unit) or abs(value-model.predict(row))/model.residual_band >= 1.5:
                    sustained = False
    if status == "within_expected_bands" and not sustained:
        status = "awaiting_comparable_data"
    return {"status": status, "pair_count": len(pairs), "measurements": measurement_rows,
            "energy_change_kwh": energy_change if status != "awaiting_comparable_data" else None,
            "observed_hours": round(hours, 3) if hours is not None else None}


def setup_operations(store, intelligence, require_demo):
    router = APIRouter(prefix="/api/v1")

    def data_context(source, run_id, at):
        if run_id:
            meta = require_demo(run_id)
            start = datetime.fromisoformat(meta["start"])
            now = at.astimezone(LOCAL_TZ) if at else start + timedelta(hours=meta["duration_hours"] - 1)
            if not start <= now < start + timedelta(hours=meta["duration_hours"]):
                raise HTTPException(422, "Time is outside the demo run")
            return run_id, "synthetic", now
        return "live", source, datetime.now(LOCAL_TZ)

    def diagnosis_at(dataset, source, now, asset):
        snapshot = (store.analysis_snapshot("live", source) if dataset == "live" else
                    intelligence.at_demo_time(dataset, now))
        return next(row for row in snapshot["equipment"] if row["equipment_id"] == asset)

    def snapshot_at(dataset, source, now):
        return (store.analysis_snapshot("live", source) if dataset == "live"
                else intelligence.at_demo_time(dataset, now))

    @router.post("/demo/runs/{run_id}/actions")
    def demo_action(run_id: str, body: DemoAction):
        metadata = require_demo(run_id)
        if not metadata.get("presenter_session"):
            raise HTTPException(409, "Start a fresh presenter session before recording simulated actions")
        select_asset(body.equipment_id)
        dataset, provenance, now = data_context("synthetic", run_id, body.at)
        if not body.approved:
            raise HTTPException(422, "Explicit presenter approval is required")
        if body.kind == "schedule":
            if body.planned_at is None or body.planned_at < now:
                raise HTTPException(422, "Choose a future simulated maintenance start")
            diagnosis = diagnosis_at(dataset, provenance, now, body.equipment_id)
            end = body.planned_at+timedelta(minutes=body.duration_minutes)
            if diagnosis["intervention_deadline"] and end > datetime.fromisoformat(diagnosis["intervention_deadline"]):
                raise HTTPException(422, "This window ends after the current intervention deadline")
            store.set_maintenance_plan(dataset, provenance, body.equipment_id, body.planned_at, body.duration_minutes)
        else:
            record = {"equipment_id":body.equipment_id,"performed_at":now.isoformat(),
                      "action":body.findings,"provenance":"synthetic","record_type":"completed_maintenance"}
            with store.connect() as db:
                exists = db.execute("SELECT 1 FROM maintenance WHERE dataset_id=? AND happened_at=? AND equipment_id=?",
                                    (dataset,now.isoformat(),body.equipment_id)).fetchone()
                if not exists:
                    store._write_records(db,dataset,(),(record,))
        with store.connect() as db:
            db.execute("DELETE FROM analysis_snapshots WHERE dataset_id=?", (dataset,))
            db.execute("DELETE FROM analysis_notifications WHERE dataset_id=?", (dataset,))
        intelligence.replay(dataset)
        return {"status":"simulated_action_recorded","kind":body.kind,"equipment_id":body.equipment_id,
                "simulated_at":now.isoformat(),"recorded_at":datetime.now(LOCAL_TZ).isoformat()}

    @router.get("/solutions")
    def solutions(source: Source = "synthetic", run_id: str | None = None, at: AwareDatetime | None = None):
        dataset, provenance, now = data_context(source, run_id, at)
        snapshot = snapshot_at(dataset, provenance, now)
        orders = store.work_orders(provenance) if dataset == "live" else []
        notifications = store.analysis_notifications(dataset, provenance, 0, 5000)
        lead_times = []
        for asset in EQUIPMENT:
            alerts = [n for n in notifications if n["equipment_id"] == asset
                      and datetime.fromisoformat(n["timestamp"]) <= now]
            detected = next((n for n in alerts if "detected" in n["reasons"]), None)
            reached = next((n for n in alerts if (n.get("risk_window") or {}).get("status") == "threshold_reached"), None)
            if detected and reached:
                hours = (datetime.fromisoformat(reached["timestamp"]) -
                         datetime.fromisoformat(detected["timestamp"])).total_seconds()/3600
                lead_times.append({"equipment_id": asset, "hours": max(0,round(hours,2)),
                                   "basis": "Detection to observed analytical screening-threshold crossing"})
        prevention = [{"equipment_id": o["equipment_id"], "finding": o["confirmed_fault"] or o["inspection_findings"],
                       "recommendation": "Retain this confirmed service finding and compare the same signals under matched conditions at the next inspection."}
                      for o in orders if o["inspection_findings"]]
        return {"as_of": snapshot["as_of"], "tasks": rank_tasks(snapshot),
                "interventions": {d["equipment_id"]: interventions(d) for d in snapshot["equipment"]},
                "work_orders": orders, "provenance": provenance,
                "preventive_measures": prevention,
                "benefits": {"early_detection_lead_times": lead_times,
                             "avoided_downtime_hours": None, "false_alarm_reduction_percent": None,
                             "basis": "A verified counterfactual and labelled evaluation set are required."}}

    @router.post("/work-orders", status_code=201)
    def create_work_order(body: WorkOrderRequest, source: Source = "synthetic"):
        select_asset(body.equipment_id)
        d = diagnosis_at("live", source, datetime.now(LOCAL_TZ), body.equipment_id)
        option = next((item for item in interventions(d) if item["id"] == body.intervention_id), None)
        if option is None:
            raise HTTPException(409, "This intervention is no longer supported by the current analysis")
        for existing in store.work_orders(source):
            if existing["equipment_id"] == body.equipment_id and existing["intervention_id"] == option["id"] and existing["status"] != "completed":
                return existing
        order = {"id": str(uuid4()), "equipment_id": body.equipment_id, "intervention_id": option["id"],
                 "title": option["title"], "status": "draft", "created_at": datetime.now(LOCAL_TZ).isoformat(),
                 "diagnostic_evidence": d["supporting_evidence"], "risk_window": d["risk_window"],
                 "duration_minutes": option["duration_minutes"], "prerequisites": option["prerequisites"],
                 "inspection_findings": "", "confirmed_fault": "", "engineering_approved": False,
                 "provenance": source}
        store.save_work_order(order, source)
        return order

    @router.put("/work-orders/{order_id}")
    def update_work_order(order_id: str, body: WorkOrderUpdate, source: Source = "synthetic"):
        order = next((item for item in store.work_orders(source) if item["id"] == order_id), None)
        if not order:
            raise HTTPException(404, "Work order not found")
        if order["status"] == "completed":
            raise HTTPException(409, "This work order is already completed")
        if body.completion_action and not body.engineering_approved:
            raise HTTPException(422, "Confirm engineering approval before recording corrective completion")
        order.update(body.model_dump(exclude_none=True))
        order["status"] = "inspected"
        if body.completion_action:
            stamp = datetime.now(LOCAL_TZ)
            order.update(status="completed", completed_at=stamp.isoformat())
        try:
            store.save_work_order(order, source)
        except ValueError as exc:
            raise HTTPException(409,str(exc)) from exc
        if body.completion_action:
            intelligence.refresh_live(datetime.now(LOCAL_TZ), source)
        return order

    @lru_cache(maxsize=1)
    def demand_profile():
        hours = defaultdict(list)
        reference = store.analysis_observations("live", "synthetic", reference=True, limit=720)["CHL-01"]
        for row in reference:
            stamp = datetime.fromisoformat(row["timestamp"])
            demand = row["context"].get("cooling_demand_percent")
            if demand is not None:
                hours[stamp.weekday() >= 5, stamp.hour].append(demand)
        return {key: median(values) for key, values in hours.items()}

    @router.get("/monitoring/{equipment_id}")
    def monitoring(equipment_id: str, signal: str | None = None,
                   hours: Annotated[int, Query(ge=6, le=72)] = 24,
                   source: Source = "synthetic", run_id: str | None = None, at: AwareDatetime | None = None):
        select_asset(equipment_id)
        units = SIGNALS[equipment_id]
        if signal is not None and signal not in units:
            raise HTTPException(404, "Signal not found")
        dataset, provenance, now = data_context(source, run_id, at)
        bank = intelligence.baseline(dataset)
        signal = signal or next((name for name in units if (equipment_id, name) in bank), next(iter(units)))
        rows = store.observation_window(dataset, provenance, equipment_id, now - timedelta(hours=hours), now)
        latest = rows[-1] if rows else next(iter(store.analysis_observations(
            dataset, provenance, at=now, limit=1
        )[equipment_id]), None)

        def metrics(row, name):
            value = row["measurements"].get(name)
            model = bank.get((equipment_id, name))
            comparable = (row["context"].get("operating_mode") in {"normal", "setback", "startup"}
                          and all(key in row["context"] for key in CONTEXT_FIELDS))
            if row["context"].get("operating_mode") == "startup" and name in {
                "current", "power_factor", "voltage", "rotational_speed", "efficiency",
            }:
                comparable = False
            expected = model.predict(row) if model and comparable else None
            observed = value if is_plausible(value, units[name]) else None
            observed_reason = None
            if observed is None:
                observed_reason = ("Not applicable while equipment is stopped" if name == "efficiency"
                                   and row["context"].get("operating_mode") in {"unpowered", "off", "shutdown"}
                                   else "Measurement missing" if value is None else "Measurement failed plausibility validation")
            baseline_reason = None
            if model is None:
                baseline_reason = "Status signal; numerical baseline is not applicable" if units[name] == "state" else "No learned baseline for this signal"
            elif not comparable:
                baseline_reason = ("Baseline comparison deferred during startup or shutdown" if row["context"].get("operating_mode") in {"startup","unpowered","off","shutdown"}
                                   else "Operating context is incomplete")
            return {"observed": observed, "expected": round(expected, 4) if expected is not None else None,
                    "band": round(model.residual_band, 4) if expected is not None else None,
                    "observed_reason": observed_reason, "baseline_reason": baseline_reason,
                    "deviation": round(observed - expected, 4) if isinstance(observed, (int, float))
                    and expected is not None else None}

        readings = [{"id": name, "unit": unit, **metrics(latest, name)} for name, unit in units.items()] if latest else []
        sampled, gaps = chart_observations(rows, signal, hours*30)
        interval_total = signal in {"energy_consumption", "cycle_count", "operating_hours"}
        points = []
        for row in sampled:
            point = {"timestamp": row["timestamp"], **metrics(row, signal), "kind": "observation"}
            if interval_total and isinstance(point["observed"], (int,float)):
                point["observed"] = round(point["observed"]*3600/row["interval_seconds"], 5)
            points.append(point)
        points.extend({"timestamp": gap["start_at"], "observed": None, "expected": None, "kind": "gap"}
                      for gap in gaps)
        points.sort(key=lambda point: datetime.fromisoformat(point["timestamp"]))
        maintenance = [
            {"performed_at": row["performed_at"], "action": row["action"], "provenance": row["provenance"]}
            for row in store.records(dataset)["maintenance"]
            if row["equipment_id"] == equipment_id and datetime.fromisoformat(row["performed_at"]) <= now
            and row["provenance"] in {provenance, "synthetic_ground_truth" if provenance == "synthetic" else provenance}
        ]
        return {"last_updated": latest["timestamp"] if latest else None, "context": latest["context"] if latest else {},
                "provenance": provenance, "readings": readings, "signal": signal, "unit": units[signal],
                "points": points, "chart_unit": units[signal]+"/h" if interval_total else units[signal],
                "series_basis": "Hourly rate calculated from each recorded interval total" if interval_total else "Recorded measurement",
                "gaps": gaps, "maintenance_history": maintenance,
                "sampling_policy": "Actual first, minimum, maximum and last observations per time bucket",
                "as_of": now.isoformat(), "interval_seconds": latest["interval_seconds"] if latest else None}

    @router.get("/maintenance-windows/{equipment_id}")
    def maintenance_windows(equipment_id: str, duration: Annotated[int, Query(ge=15, le=480)] = 60,
                            source: Source = "synthetic", run_id: str | None = None,
                            at: AwareDatetime | None = None):
        select_asset(equipment_id)
        dataset, provenance, now = data_context(source, run_id, at)
        diagnosis = diagnosis_at(dataset, provenance, now, equipment_id)
        deadline = diagnosis["intervention_deadline"]
        end = min(datetime.fromisoformat(deadline), now + timedelta(hours=72)) if deadline else now + timedelta(hours=48)
        start = now.replace(minute=0, second=0, microsecond=0) + timedelta(hours=1)
        span = timedelta(minutes=duration)
        _, planned = store.analysis_maintenance(dataset, provenance)
        shared_assets = {equipment_id}
        if equipment_id in {"CHL-01", "PMP-02", "CL-01", "EP-01"}:
            shared_assets.update({"CHL-01", "PMP-02", "CL-01", "EP-01"})
        reserved = [(datetime.fromisoformat(p["planned_at"]),
                     datetime.fromisoformat(p["planned_at"])+timedelta(minutes=p["duration_minutes"]))
                    for p in planned if p["equipment_id"] in shared_assets and p["equipment_id"] != equipment_id]
        profile = demand_profile()
        candidates = []
        while start + span <= end:
            if any(start < finish and start+span > beginning for beginning, finish in reserved):
                start += timedelta(hours=1)
                continue
            future_hours = [start + timedelta(hours=offset) for offset in range((duration + 59) // 60)]
            demand = [profile.get((hour.weekday() >= 5, hour.hour)) for hour in future_hours]
            if None not in demand:
                local_peak = any(hour.weekday() < 5 and 8 <= hour.hour < 18 for hour in future_hours)
                weighted = sum(value * min(60, duration - 60 * index) for index, value in enumerate(demand))
                candidates.append({"start": start.isoformat(), "end": (start + span).isoformat(),
                                   "expected_demand_percent": round(weighted / duration, 1),
                                   "load_period": "Peak" if local_peak else "Off-peak"})
            start += timedelta(hours=1)
        candidates.sort(key=lambda window: (window["load_period"] == "Peak", window["expected_demand_percent"],
                                            window["start"]))
        windows = []
        for candidate in candidates:
            if all(candidate["start"] >= existing["end"] or candidate["end"] <= existing["start"] for existing in windows):
                windows.append(candidate)
            if len(windows) == 3:
                break
        return {"windows": windows, "asset": equipment_id, "duration_minutes": duration,
                "deadline": deadline, "demand_basis": "Historical synthetic demand for comparable hours",
                "redundancy": "No standby unit is registered in this equipment group."}

    @router.post("/completed-maintenance/{equipment_id}", status_code=201)
    def record_maintenance(equipment_id: str, completion: Completion, source: Source = "synthetic"):
        select_asset(equipment_id)
        now = datetime.now(LOCAL_TZ)
        performed_at = completion.performed_at.astimezone(LOCAL_TZ)
        if performed_at > now:
            raise HTTPException(422, "Completion time cannot be in the future")
        try:
            record = store.record_completed_maintenance(equipment_id, performed_at, completion.action, source)
        except ValueError as exc:
            raise HTTPException(409, str(exc)) from exc
        intelligence.refresh_live(now, source)
        return record

    @router.get("/recovery/{equipment_id}")
    def recovery(equipment_id: str, source: Source = "synthetic", run_id: str | None = None,
                 at: AwareDatetime | None = None):
        select_asset(equipment_id)
        dataset, provenance, now = data_context(source, run_id, at)
        history = [row for row in store.records(dataset)["maintenance"]
                   if row["equipment_id"] == equipment_id and datetime.fromisoformat(row["performed_at"]) <= now
                   and (row.get("record_type") == "completed_maintenance" and row["provenance"] == provenance
                        or run_id and row["provenance"] == "synthetic_ground_truth")]
        if not history:
            return {"status": "no_completion", "record": None, "measurements": [], "pair_count": 0,
                    "energy_change_kwh": None, "observed_hours": None}
        history.sort(key=lambda row: datetime.fromisoformat(row["performed_at"]))
        last = history[-1]
        performed_at = datetime.fromisoformat(last["performed_at"])
        earliest = performed_at - timedelta(hours=72)
        if len(history) > 1:
            earliest = max(earliest, datetime.fromisoformat(history[-2]["performed_at"]))
        rows = store.observation_window(dataset, provenance, equipment_id, earliest, now)
        diagnosis = diagnosis_at(dataset, provenance, now, equipment_id)
        comparison = recovery_comparison(equipment_id, last, rows, intelligence.baseline(dataset), diagnosis)
        return {"record": {key: last[key] for key in ("performed_at", "action", "provenance")},
                **comparison}

    @router.get("/exports")
    def export_operations(
        kind: str = "all", format: Literal["csv", "json"] = "json",
        source: Source = "synthetic", run_id: str | None = None,
        at: AwareDatetime | None = None, since: AwareDatetime | None = None,
        tariff: Annotated[float | None, Query(ge=0, le=100)] = None,
    ):
        if kind not in (*EXPORT_KINDS, "all"):
            raise HTTPException(422, "Unsupported export kind")
        dataset, provenance, now = data_context(source, run_id, at)
        start = since.astimezone(LOCAL_TZ) if since else now-timedelta(days=30)
        if start > now or now-start > timedelta(days=90):
            raise HTTPException(422, "Export range must be ordered and at most 90 days")
        snapshot = snapshot_at(dataset, provenance, now)
        operational = solutions(source, run_id, at)
        receipts = {(item["equipment_id"], item["timestamp"]): item for item in store.receipts()} if dataset == "live" and provenance == "reported_unverified" else {}
        meta = store.dataset(dataset)
        sections = {}
        selected = EXPORT_KINDS if kind == "all" else (kind,)
        for section in selected:
            if section == "telemetry":
                records = []
                for asset in EQUIPMENT:
                    for row in store.observation_window(dataset, provenance, asset, start, now):
                        receipt = receipts.get((asset, row["timestamp"]))
                        records.append(dict(row, equipment_id=asset,
                                            received_at=receipt["received_at"] if receipt else None,
                                            transmission_metadata=receipt["metadata"] if receipt else None))
            elif section == "ai_findings":
                records = snapshot["equipment"]
            elif section == "incident_timelines":
                records = [dict(event, incident_id=incident["id"],
                                originating_equipment_id=incident["originating_equipment_id"])
                           for incident in snapshot["incidents"] for event in incident["timeline"]]
                records.extend({
                    "timestamp": event["timestamp"], "incident_id": event["incident_id"],
                    "equipment_id": event["equipment_id"], "event": "notification_recorded",
                    "reasons": event["reasons"], "urgency": event["urgency"],
                    "originating_equipment_id": event.get("originating_equipment_id"),
                } for event in store.analysis_notifications(dataset, provenance, 0, 5000)
                    if start <= datetime.fromisoformat(event["timestamp"]) <= now)
                records.sort(key=lambda event: datetime.fromisoformat(event["timestamp"]))
            elif section == "predictions":
                records = [{"equipment_id": d["equipment_id"], "as_of": snapshot["as_of"],
                            "risk_window": d["risk_window"], "intervention_deadline": d["intervention_deadline"],
                            "deterioration_rate": d["deterioration_rate"], "predicted_symptoms": d["predicted_symptoms"]}
                           for d in snapshot["equipment"]]
            elif section == "maintenance_recommendations":
                records = [{"equipment_id": asset, **option} for asset, options in operational["interventions"].items() for option in options]
            elif section == "schedules":
                _, plans = store.analysis_maintenance(dataset, provenance)
                records = [dict(row, status="user_approved", provenance=provenance) for row in plans]
            elif section == "work_orders":
                records = operational["work_orders"]
            elif section in {"recovery", "sustainability"}:
                records = []
                for asset in EQUIPMENT:
                    comparison = recovery(asset, source, run_id, at)
                    if section == "recovery":
                        records.append({"equipment_id": asset, **comparison})
                    else:
                        energy = comparison.get("energy_change_kwh")
                        hours = comparison.get("observed_hours")
                        records.append({
                            "equipment_id": asset, "as_of": snapshot["as_of"], "observation_provenance": provenance,
                            "matched_power_reduction_kw": round(energy/hours, 5) if energy is not None and hours else None,
                            "operating_hours": hours, "energy_savings_kwh": energy,
                            "electricity_tariff_rm_kwh": tariff,
                            "electricity_savings_rm": round(energy*tariff, 5) if energy is not None and tariff is not None else None,
                            "energy_formula": "Comparable power reduction (kW) x matched operating hours",
                            "cost_formula": "Energy savings (kWh) x user-supplied tariff (RM/kWh)",
                            **operational["benefits"],
                            "preventive_measures": [p for p in operational["preventive_measures"] if p["equipment_id"] == asset],
                        })
            sections[section] = records
        metadata = {
            "export_kind": kind, "exported_at": datetime.now(LOCAL_TZ).isoformat(),
            "analysis_as_of": snapshot["as_of"], "timezone": LOCAL_TZ.key, "source": provenance,
            "scope_start": start.isoformat(), "scope_end": now.isoformat(),
            "simulation_label": meta.get("label") if dataset != "live" else
                                "Internal synthetic live" if provenance == "synthetic" else None,
            "network_verification": "5G-ready. Actual network type has not been verified.",
            "assumptions": [
                "Telemetry uses the selected time range. Other sections are as-of snapshots.",
                "Remote synthetic labels are stored per receipt and excluded from diagnostic inputs.",
                "Reported telemetry is unverified and compared provisionally with a synthetic healthy reference.",
                "Forecasts estimate screening threshold crossings. Intervention durations are provisional.",
                "Negative energy savings represent increased consumption.",
                "The CSV is normalized by section, record index and field path.",
            ],
        }
        return export_response(metadata, sections, format, intelligence.settings.ingest_token)

    return router
