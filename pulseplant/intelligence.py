"""Continuous analysis and notification lifecycle for live and replay telemetry."""

from collections import defaultdict
from dataclasses import asdict
from datetime import datetime, timedelta
from threading import RLock

from .catalog import SIGNALS, Baselines
from .diagnostics import evaluate
from .learning import score_samples, train_baselines
from .simulator import DEMO_START, generate

GRADES = ("unknown", "normal", "notice", "warning", "urgent", "critical")
UNCERTAIN = {"insufficient_evidence", "sensor_error", "connectivity_interruption"}
ANALYSIS_VERSION = 2
PHYSICAL_FAULTS = {"mechanical_deterioration", "electrical_fault", "hydraulic_fault"}


def build_notifications(snapshot, previous):
    assets = {item["equipment_id"]: item for item in snapshot["equipment"]}
    active = {}
    events = []
    for incident in snapshot["incidents"]:
        origin = incident["originating_equipment_id"]
        members = [assets[asset] for asset in incident["equipment_ids"]]
        primary = (assets[origin] if origin in incident["equipment_ids"] else
                   max(members, key=lambda item: (GRADES.index(item["severity"]),
                                                   len(item["supporting_evidence"]))))
        key = incident["id"]
        old = previous.get(key)
        symptoms = sorted({f"{item['equipment_id']}.{symptom['signal_id']}" for item in members
                           for symptom in item["current_symptoms"]})
        unsuitable_plans = [
            {"equipment_id": item["equipment_id"], "planned_at": item["maintenance"]["planned_at"],
             "intervention_deadline": item["intervention_deadline"]}
            for item in members if (item["maintenance"] or {}).get("schedule_unsuitable")
        ]
        unsuitable = bool(unsuitable_plans)
        risk = primary["risk_window"]
        # Compare relative lead times so ordinary passage of replay time cannot
        # cause repeated notifications about an unchanged forecast.
        deadline = primary["intervention_deadline"]
        now = datetime.fromisoformat(snapshot["as_of"])
        lead_hours = ((datetime.fromisoformat(deadline) - now).total_seconds() / 3600
                      if deadline else None)
        if risk and risk["status"] == "threshold_reached":
            risk_rank = 5
        elif risk:
            projected_hours = (datetime.fromisoformat(risk["earliest_at"]) - now).total_seconds() / 3600
            risk_rank = 1 + sum(projected_hours <= threshold for threshold in (24, 12, 4))
        else:
            risk_rank = 0
        event = {
            "incident_id": key, "equipment_id": primary["equipment_id"],
            "equipment_name": primary["equipment_name"], "originating_equipment_id": origin,
            "affected_equipment_ids": incident["affected_equipment_ids"],
            "fault_category": primary["fault_category"], "urgency": incident["severity"],
            "summary": primary["explanation"], "symptoms": symptoms,
            "supporting_evidence": primary["supporting_evidence"],
            "risk_window": risk, "intervention_deadline": deadline,
            "recommended_action": primary["recommended_intervention"],
            "schedule_unsuitable": unsuitable, "unsuitable_plans": unsuitable_plans, "evidence_status": "current",
            "first_detected_at": old["first_detected_at"] if old else snapshot["as_of"],
            "previous_urgency": old["urgency"] if old else None,
            "previous_risk_window": old["risk_window"] if old else None,
            "previous_deadline": old["intervention_deadline"] if old else None,
        }
        active[key] = event | {"lead_hours": lead_hours, "risk_rank": risk_rank}
        reasons = []
        if old is None:
            reasons.append("detected")
        else:
            if set(symptoms) - set(old["symptoms"]):
                reasons.append("new_symptoms")
            old_hours = old["lead_hours"]
            if (GRADES.index(event["urgency"]) > GRADES.index(old["urgency"]) or risk_rank > old["risk_rank"]
                    or (lead_hours is not None and old_hours is not None and old_hours > 0.5
                        and lead_hours < old_hours * 0.55)):
                reasons.append("risk_increased")
        if unsuitable and (old is None or not old["schedule_unsuitable"]):
            reasons.append("schedule_unsuitable")
        if reasons:
            events.append(event | {"timestamp": snapshot["as_of"], "reasons": reasons})

    for key, old in previous.items():
        if key in active:
            continue
        previous_asset = assets[old["equipment_id"]]
        if old["fault_category"] in PHYSICAL_FAULTS and previous_asset["fault_category"] in UNCERTAIN:
            active[key] = old | {"evidence_status": "awaiting_confirmation"}
            continue
        key_link = previous_asset["originating_equipment_id"]
        consolidated = key_link and key_link != old["equipment_id"] and any(
            event["originating_equipment_id"] == key_link for event in active.values()
        )
        if consolidated:
            continue
        events.append({key: value for key, value in old.items() if key not in {"lead_hours", "risk_rank"}}
                      | {"timestamp": snapshot["as_of"], "reasons": ["no_longer_detected"],
                         "evidence_status": "cleared_from_current_analysis"})
    return active, events


class Intelligence:
    def __init__(self, store, settings):
        self.store = store
        self.settings = settings
        self.lock = RLock()
        self.live_bank = {}
        self.demo_banks = {}

    def train_live(self, historical_hours):
        rows = self.store.analysis_observations("live", "synthetic", reference=True, limit=historical_hours)
        self.live_bank = train_baselines(rows, SIGNALS)

    def baseline(self, dataset):
        if dataset == "live":
            return self.live_bank
        config = self.store.dataset(dataset).get("reference_baselines", asdict(self.settings.baselines))
        key = tuple(sorted(config.items()))
        if key not in self.demo_banks:
            rows = defaultdict(list)
            design = Baselines(**config)
            for hour in range(720, 0, -1):
                frame = generate(DEMO_START - timedelta(hours=hour), 3600, 42, design)
                for asset, measurements in frame.equipment.items():
                    rows[asset].append({"timestamp": frame.timestamp.isoformat(), "context": frame.context,
                                        "measurements": measurements})
            self.demo_banks[key] = train_baselines(rows, SIGNALS)
        return self.demo_banks[key]

    def maintenance(self, dataset, provenance):
        records, plans = self.store.analysis_maintenance(dataset, provenance)
        history = defaultdict(list)
        for row in records:
            history[row["equipment_id"]].append(
                {"performed_at": datetime.fromisoformat(row["happened_at"]), "action": row["action"]}
            )
        return history, {row["equipment_id"]: (datetime.fromisoformat(row["planned_at"]), row["duration_minutes"])
                         for row in plans}

    def make_snapshot(self, series, now, provenance, bank, history, plans):
        snapshot = evaluate(series, now, self.settings.risk_threshold, history, plans)
        coverage = {asset: sum(key[0] == asset for key in bank) for asset in SIGNALS}
        snapshot.update(
            observation_provenance=provenance, baseline_provenance="synthetic_healthy_reference",
            analysis_provenance="analytical_estimate",
            forecast_scope="Contextual screening threshold only. Projections use up to a 72-hour horizon.",
            risk_threshold_bands=self.settings.risk_threshold, modeled_signals_by_equipment=coverage,
            analysis_version=ANALYSIS_VERSION,
        )
        if provenance == "reported_unverified":
            snapshot["calibration_note"] = (
                "Reported readings are provisionally compared with a simulated plant reference. "
                "Site-specific calibration and field verification are required."
            )
        return snapshot

    def refresh_live(self, now, provenance):
        with self.lock:
            rows = self.store.analysis_observations("live", provenance, at=now)
            old = self.store.analysis_snapshot("live", provenance)
            if old and datetime.fromisoformat(old["as_of"]) > now:
                return old
            history, plans = self.maintenance("live", provenance)
            series = score_samples(rows, self.live_bank, SIGNALS)
            snapshot = self.make_snapshot(series, now, provenance, self.live_bank, history, plans)
            previous = {item["equipment_id"]: item for item in old["equipment"]} if old else {}
            for item in snapshot["equipment"]:
                if item["fault_category"] != "connectivity_interruption":
                    continue
                last = previous.get(item["equipment_id"])
                if last is not None:
                    item["last_known_condition"] = last.get("last_known_condition") or {
                        key: last.get(key) for key in (
                            "stage", "severity", "health_score", "fault_category", "component_id",
                            "explanation", "current_symptoms", "risk_window", "last_observed_at",
                        )
                    }
            active, events = build_notifications(snapshot, old.get("active_notifications", {}) if old else {})
            snapshot["active_notifications"] = active
            self.store.save_analysis("live", provenance, snapshot, events)
            return snapshot

    def replay(self, dataset):
        with self.lock:
            old = self.store.analysis_snapshot(dataset, "synthetic")
            if (old is not None and old.get("analysis_version") == ANALYSIS_VERSION
                    and old["risk_threshold_bands"] == self.settings.risk_threshold):
                return
            bank = self.baseline(dataset)
            series = score_samples(self.store.analysis_observations(dataset, "synthetic"), bank, SIGNALS)
            timestamps = sorted({sample.timestamp for stream in series.values() for sample in stream})
            history, plans = self.maintenance(dataset, "synthetic")
            active, all_events = {}, []
            past = {asset: [] for asset in SIGNALS}
            for at in timestamps:
                for asset, stream in series.items():
                    index = len(past[asset])
                    if index < len(stream) and stream[index].timestamp == at:
                        past[asset].append(stream[index])
                snapshot = self.make_snapshot(past, at, "synthetic", bank, history, plans)
                active, events = build_notifications(snapshot, active)
                all_events.extend(events)
            if timestamps:
                snapshot["active_notifications"] = active
                self.store.save_analysis(dataset, "synthetic", snapshot, all_events, replace_demo_events=old is not None)

    def at_demo_time(self, dataset, now):
        with self.lock:
            bank = self.baseline(dataset)
            history, plans = self.maintenance(dataset, "synthetic")
            series = score_samples(self.store.analysis_observations(dataset, "synthetic", at=now), bank, SIGNALS)
            return self.make_snapshot(series, now, "synthetic", bank, history, plans)
