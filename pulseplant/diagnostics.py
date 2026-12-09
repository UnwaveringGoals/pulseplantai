"""From validated residuals to evidence, risks, and dependency-aware diagnoses."""

from dataclasses import dataclass
from datetime import datetime, timedelta
from math import sqrt
from statistics import median

from .catalog import DEPENDENCIES, EQUIPMENT, SIGNALS, SUPPLY
from .learning import CONTEXT_FIELDS, IDLE_MODES, is_plausible

STAGES = ("Healthy", "Early Deterioration", "Developing", "Severe", "Critical")
WATCHED_FLATLINES = {
    "motor_vibration", "vibration", "compressor_vibration", "motor_temperature",
    "compressor_temperature", "panel_temperature", "voltage", "frequency", "flow_rate", "water_flow",
}

# Prototype screening limits in engineering units. Site limits should come from the equipment operator.
SAFETY_LIMITS = {
    "EP-01": {"panel_temperature": (None, 90), "frequency": (45, 55)},
    "LFT-01": {"motor_temperature": (None, 105), "motor_vibration": (None, 12)},
    "CHL-01": {"compressor_temperature": (None, 110), "compressor_vibration": (None, 12)},
    "PMP-02": {"motor_temperature": (None, 105), "vibration": (None, 12)},
}


@dataclass(frozen=True)
class Pattern:
    name: str
    category: str
    characteristic: tuple[str, ...]
    corroborating: tuple[str, ...]
    alternative: str
    action: str
    consequence: str
    component: str | None = None


PATTERNS = {
    "LFT-01": (
        Pattern("Lift door actuation is slowing", "mechanical_deterioration", ("door_closing_duration",),
                ("door_opening_duration",), "Door track obstruction or alignment issue",
                "Inspect the door drive, guide tracks and opening and closing times.",
                "Longer lift cycles or interrupted passenger service.", "door"),
        Pattern("Lift drive degradation is suspected", "mechanical_deterioration", ("motor_vibration",),
                ("motor_temperature", "current", "travel_speed"), "Drive alignment or abnormal mechanical load",
                "Check the drive vibration and motor temperature, then inspect alignment and load.",
                "Reduced travel performance or lift unavailability.", "motor"),
    ),
    "EP-01": (
        Pattern("Electrical supply or panel loading is abnormal", "electrical_fault",
                ("voltage", "frequency", "panel_temperature"), ("current", "power_factor"),
                "Supply variation upstream or uneven downstream demand",
                "Have qualified electrical personnel check source voltage, loading and protective events.",
                "Electrical interruption may affect several plant services."),
    ),
    "PMP-02": (
        Pattern("Pump bearing or drive wear is suspected", "mechanical_deterioration", ("vibration",),
                ("motor_temperature", "efficiency"), "Pump misalignment, cavitation or a vibration sensor problem",
                "Check vibration with an independent measurement and inspect bearing condition and alignment.",
                "Lower circulation and warmer chilled-water return.", "bearing"),
        Pattern("Pump hydraulic performance has changed", "hydraulic_fault", ("flow_rate",),
                ("differential_pressure", "rotational_speed"), "A restriction elsewhere in the chilled-water circuit",
                "Compare pump head and circulation against the loop valve and chiller readings.",
                "Reduced circulation and cooling capacity."),
    ),
    "CHL-01": (
        Pattern("Chiller compressor deterioration is suspected", "mechanical_deterioration",
                ("compressor_vibration",), ("compressor_temperature", "efficiency"),
                "A compressor loading problem or a vibration sensor problem",
                "Inspect compressor vibration and temperature and compare efficiency at matched demand.",
                "Warmer supply water and greater energy use.", "compressor"),
        Pattern("Chiller water-side delivery has changed", "hydraulic_fault",
                ("water_flow", "outlet_water_temperature"), ("cooling_capacity",),
                "Upstream flow restriction or local heat-transfer loss",
                "Check the circuit flow and inlet and outlet temperatures before opening the chiller.",
                "Cooling demand may exceed delivered capacity."),
    ),
    "CL-01": (
        Pattern("Cooling-loop restriction is suspected", "hydraulic_fault", ("valve_opening",),
                ("flow_rate", "differential_pressure"), "Pump capacity loss, a strainer restriction or valve misposition",
                "Verify commanded valve position, circulation and differential pressure along the loop.",
                "Reduced cooling delivery to the building."),
        Pattern("Cooling-loop delivery has changed", "hydraulic_fault", ("flow_rate", "supply_water_temperature"),
                ("return_water_temperature",), "Reduced pump delivery or warmer chiller supply",
                "Trace circulation and supply temperature back through the pump and chiller.",
                "The building may receive less cooling."),
    ),
}


def contiguous_tail(samples):
    start = len(samples) - 1
    while start > 0:
        after, before = samples[start], samples[start - 1]
        allowed_gap = 3 * max(before.interval_seconds, after.interval_seconds)
        if (after.timestamp - before.timestamp).total_seconds() > allowed_gap:
            break
        start -= 1
    return samples[start:]


def reporting_interval(samples):
    if len(samples) < 4:
        return samples[-1].interval_seconds
    recent = samples[-7:]
    return median((after.timestamp - before.timestamp).total_seconds()
                  for before, after in zip(recent, recent[1:]))


def data_quality(asset, samples, latest):
    missing = []
    stale = []
    implausible = []
    flatlined = []
    stopped = latest.context.get("operating_mode") in IDLE_MODES | {"unpowered"}
    for name, unit in SIGNALS[asset].items():
        value = latest.measurements.get(name)
        if value is None:
            if not (name == "efficiency" and stopped):
                missing.append(name)
                previous = next((sample for sample in reversed(samples[:-1])
                                 if sample.measurements.get(name) is not None), None)
                if previous and (latest.timestamp - previous.timestamp).total_seconds() > 3 * latest.interval_seconds:
                    stale.append(name)
            continue
        if not is_plausible(value, unit):
            implausible.append(name)
            continue
        if stopped or name not in WATCHED_FLATLINES or len(samples) < 6:
            continue
        window = samples[-6:]
        values = [sample.measurements.get(name) for sample in window]
        demand = [sample.context.get("cooling_demand_percent") for sample in window]
        context_varies = None not in demand and max(demand) - min(demand) > 2.0
        # Vibration and line signals have measurable reference noise at steady load.
        reference_noise = "vibration" in name or name in {"voltage", "frequency"}
        if all(old == value for old in values) and (context_varies or reference_noise):
            flatlined.append(name)
    return {"missing": missing, "stale": stale, "implausible": implausible, "flatlined": flatlined,
            "missing_context": [name for name in CONTEXT_FIELDS if name not in latest.context]}


def active_symptoms(samples, excluded):
    findings = []
    latest = samples[-1]
    for name, (_, _, magnitude, _) in latest.residuals.items():
        if name in excluded or magnitude < 0.85:
            continue
        history = [(sample.timestamp, sample.residuals.get(name)) for sample in samples]
        recent = [point[1][2] if point[1] is not None else 0 for point in history[-4:]]
        if len(recent) < 3 or sum(value >= 1.0 for value in recent) < 3:
            continue
        start = len(history) - 1
        interrupted = 0
        while start > 0:
            point = history[start - 1][1]
            if point is not None and point[2] >= 1.0:
                interrupted = 0
            else:
                interrupted += 1
                if interrupted > 1:
                    break
            start -= 1
        first = next(timestamp for timestamp, point in history[start:] if point is not None and point[2] >= 1)
        value, expected, _, band = latest.residuals[name]
        findings.append({
            "signal_id": name, "observed": round(value, 4), "expected": round(expected, 4),
            "direction": "high" if value > expected else "low", "residual_bands": round(magnitude, 2),
            "baseline_band": round(band, 4), "first_seen_at": first.isoformat(),
            "last_seen_at": latest.timestamp.isoformat(),
        })
    return sorted(findings, key=lambda row: row["residual_bands"], reverse=True)


def forecast(samples, symptom, threshold, now):
    signal = symptom["signal_id"]
    first = samples[-1].timestamp - timedelta(hours=24)
    bins = {}
    for sample in samples:
        if signal in sample.residuals and sample.timestamp >= first:
            bins.setdefault(int(sample.timestamp.timestamp()) // 600, []).append(sample)
    points = [(group[-1].timestamp, median(sample.residuals[signal][2] for sample in group))
              for group in list(bins.values())[-30:]]
    if len(points) < 6:
        return None
    hours = [(timestamp - points[-1][0]).total_seconds() / 3600 for timestamp, _ in points]
    if hours[-1] - hours[0] < 2:
        return None
    values = [value for _, value in points]
    center_x = sum(hours) / len(hours)
    center_y = sum(values) / len(values)
    spread = sum((hour - center_x)**2 for hour in hours)
    slope = sum((hour - center_x) * (value - center_y) for hour, value in zip(hours, values)) / spread
    fitted_now = center_y - slope * center_x
    scatter = sqrt(sum((value - fitted_now - slope * hour)**2 for hour, value in zip(hours, values))
                   / (len(hours) - 2))
    rate = {"signal_id": signal, "residual_bands_per_day": round(slope * 24, 3),
            "sample_count": len(points), "trend_scatter_bands": round(scatter, 3)}
    if median(values[-3:]) >= threshold:
        rate["risk_window"] = {"status": "threshold_reached", "threshold_bands": threshold,
                               "earliest_at": now.isoformat(), "latest_at": now.isoformat(),
                               "uncertainty": "Recent measurements have already reached the screening threshold."}
        return rate
    if slope <= max(0.015, scatter / sqrt(spread)) or fitted_now >= threshold:
        return rate
    remaining = threshold - fitted_now
    central_hours = remaining / slope
    if central_hours > 72:
        return rate
    slope_error = scatter / sqrt(spread)
    margin = max(0.25, 1.65 * scatter)
    early = max(0, (remaining - margin) / (slope + 1.65 * slope_error))
    slow = slope - 1.65 * slope_error
    late = (remaining + margin) / slow if slow > 0 else float("inf")
    rate["risk_window"] = {
        "status": "projected", "threshold_bands": threshold,
        "earliest_at": (now + timedelta(hours=early)).isoformat(),
        "estimated_at": (now + timedelta(hours=central_hours)).isoformat(),
        "latest_at": (now + timedelta(hours=late)).isoformat() if late <= 72 else None,
        "fitted_residual_bands": round(fitted_now, 3),
        "uncertainty": ("Trend range uses observed residual scatter and slope uncertainty. "
                        "The upper bound is omitted when it extends beyond 72 hours."),
    }
    return rate


def safety_flags(asset, latest):
    flags = []
    values = latest.measurements
    for signal, (lower, upper) in SAFETY_LIMITS.get(asset, {}).items():
        value = values.get(signal)
        if (is_plausible(value, SIGNALS[asset][signal]) and
                ((lower is not None and 0 < value < lower) or (upper is not None and value > upper))):
            flags.append((signal, value))
    status = {"EP-01": ("breaker_status", "open"), "LFT-01": ("fault_status", "fault"),
              "CL-01": ("leakage_status", "leak")}.get(asset)
    if status is not None and values.get(status[0]) == status[1]:
        if asset != "EP-01" or latest.context.get("operating_mode") not in IDLE_MODES:
            flags.append(status)
    if asset == "EP-01" and latest.context.get("operating_mode") not in IDLE_MODES:
        voltage = values.get("voltage")
        frequency = values.get("frequency")
        if (is_plausible(voltage, "V") and voltage < 20
                and (values.get("breaker_status") == "open" or frequency == 0)):
            flags.append(("voltage", voltage))
    return dict(flags)


def explicit_safety(asset, samples, latest):
    flags = safety_flags(asset, latest)
    if not flags:
        return []
    first = dict.fromkeys(flags, latest.timestamp)
    continuing = flags.keys()
    for older in reversed(samples[:-1]):
        continuing = continuing & safety_flags(asset, older).keys()
        if not continuing:
            break
        for signal in continuing:
            first[signal] = older.timestamp
    return [{"signal_id": signal, "observed": value, "first_seen_at": first[signal].isoformat(),
             "last_seen_at": latest.timestamp.isoformat(), "reason": "Direct status or prototype safety screening limit."}
            for signal, value in flags.items()]


def empty_diagnosis(asset, category, explanation, latest=None):
    return {
        "equipment_id": asset, "equipment_name": EQUIPMENT[asset]["name"], "component_id": None,
        "fault_category": category, "stage": None, "severity": "unknown", "health_score": None,
        "health_explanation": "Equipment health is undetermined with the available observations.",
        "explanation": explanation, "evidence_strength": "limited",
        "originating_equipment_id": None, "affected_equipment_ids": [],
        "current_symptoms": [], "predicted_symptoms": [], "supporting_evidence": [],
        "contradictory_evidence": [], "alternative_causes": [], "timeline": [],
        "first_abnormal_at": None, "last_observed_at": latest.timestamp.isoformat() if latest else None,
        "deterioration_rate": None, "risk_window": None, "intervention_deadline": None,
        "recommended_intervention": None, "operational_consequence": None,
        "maintenance": None, "data_quality": {}, "operating_mode": None,
    }


def diagnose(asset, samples, now, risk_threshold, maintenance=(), schedule=None):
    if not samples:
        return empty_diagnosis(asset, "insufficient_evidence", "No telemetry has been received for this source.")
    latest = samples[-1]
    cadence = reporting_interval(samples)
    if (now - latest.timestamp).total_seconds() > 3 * cadence:
        result = empty_diagnosis(asset, "connectivity_interruption",
                                 "The latest equipment packet is older than three reporting intervals.", latest)
        result.update(severity="warning", first_abnormal_at=(latest.timestamp + timedelta(
            seconds=3 * cadence)).isoformat(),
            recommended_intervention="Check the transmitter and data path, then verify equipment locally.",
            operational_consequence="Equipment status is uncertain while telemetry is unavailable.",
            supporting_evidence=[{"last_packet_at": latest.timestamp.isoformat(),
                                  "expected_interval_seconds": cadence}],
            alternative_causes=["Communications interruption", "Transmitter power loss or feed stopped"])
        result["timeline"] = [{"timestamp": result["first_abnormal_at"], "event": "telemetry_overdue",
                               "equipment_id": asset}]
        return result

    samples = contiguous_tail(samples)
    last_service = next((item for item in reversed(maintenance) if item["performed_at"] <= now), None)
    corrective = next((item for item in reversed(maintenance)
                       if item["performed_at"] <= now and item["action"] != "Routine equipment inspection"), None)
    if corrective is not None:
        samples = [sample for sample in samples if sample.timestamp >= corrective["performed_at"]]
    quality = data_quality(asset, samples, latest)
    bad = set(quality["implausible"] + quality["flatlined"])
    symptoms = active_symptoms(samples, bad) if samples else []
    names = {item["signal_id"] for item in symptoms}
    safety = explicit_safety(asset, samples, latest)
    matches = []
    for pattern in PATTERNS[asset]:
        signature = [name for name in pattern.characteristic if name in names]
        corroboration = [name for name in pattern.corroborating if name in names]
        if signature and (corroboration or len(signature) >= 2 or
                          pattern.category == "hydraulic_fault" or pattern.category == "electrical_fault"):
            matches.append((3 * len(signature) + len(corroboration), pattern, signature, corroboration))
    if matches:
        _, pattern, signature, corroboration = max(matches, key=lambda item: item[0])
        origin = asset if corroboration or len(signature) >= 2 else None
    else:
        pattern, signature, corroboration, origin = None, [], [], None

    result = empty_diagnosis(asset, "insufficient_evidence", "Too few comparable observations for diagnosis.", latest)
    result.update(data_quality=quality, current_symptoms=safety + symptoms, operating_mode=latest.context.get("operating_mode"),
                  maintenance={"last_service": last_service["performed_at"].isoformat() if last_service else None,
                               "last_action": last_service["action"] if last_service else None,
                               "planned_at": schedule[0].isoformat() if schedule else None,
                               "planned_duration_minutes": schedule[1] if schedule else None})
    if pattern or safety:
        category = pattern.category if pattern else {
            "EP-01": "electrical_fault", "CL-01": "hydraulic_fault",
        }.get(asset, "mechanical_deterioration")
        best = sorted([item["residual_bands"] for item in symptoms], reverse=True)
        weight = min(1.0, (0.72 * best[0] + 0.28 * best[min(1, len(best) - 1)]) / risk_threshold) if best else 0
        index = 4 if safety else 3 if weight >= 0.85 else 2 if weight >= 0.49 else 1
        health = 0 if safety else round(100 - 82 * weight)
        missing_evidence = [name for name in pattern.corroborating if name not in names] if pattern else []
        result.update(
            fault_category=category, stage=STAGES[index], severity=("notice", "warning", "urgent", "critical")[index - 1],
            health_score=health, health_explanation=(
                "A direct safety or equipment status triggered the critical stage." if safety else
                "Score falls as the two strongest sustained deviations widen beyond the contextual baseline."),
            explanation=pattern.name + "." if pattern else "A direct equipment or safety signal requires review.",
            component_id=f"{asset}.{pattern.component}" if pattern and pattern.component and corroboration else None,
            originating_equipment_id=origin,
            evidence_strength="corroborated" if len(signature) + len(corroboration) >= 2 else "limited",
            supporting_evidence=safety + symptoms,
            contradictory_evidence=[f"No sustained abnormality in {name.replace('_', ' ')}."
                                    for name in missing_evidence if name in latest.residuals and name not in bad],
            alternative_causes=[pattern.alternative] if pattern else ["Local sensor or protective-device issue"],
            recommended_intervention=pattern.action if pattern else
            "Follow site safety procedures and verify the direct alarm promptly with qualified personnel.",
            operational_consequence=pattern.consequence if pattern else "The affected equipment may stop providing service.",
        )
        if safety:
            result["recommended_intervention"] = (
                "Follow site safety procedures and verify the direct alarm promptly with qualified personnel."
            )
        predictions = [trend for item in symptoms if (trend := forecast(samples, item, risk_threshold, now))]
        result["deterioration_rate"] = max(predictions, key=lambda item: item["residual_bands_per_day"], default=None)
        risk_trends = sorted((item for item in predictions if "risk_window" in item),
                             key=lambda item: item["risk_window"]["earliest_at"])
        emerging = []
        if pattern:
            for signal in (*pattern.characteristic, *pattern.corroborating):
                if signal in names or signal in bad:
                    continue
                trend = forecast(samples, {"signal_id": signal}, 1.0, now)
                if trend and trend.get("risk_window", {}).get("status") == "projected":
                    emerging.append(dict(trend, prediction="potential_new_symptom",
                                         description=f"{signal.replace('_', ' ').capitalize()} is trending "
                                         "toward the first abnormal band."))
        result["predicted_symptoms"] = (emerging + [
            dict(item, prediction="worsening_symptom",
                 description=f"{item['signal_id'].replace('_', ' ').capitalize()} may enter or remain "
                 "outside its contextual risk band.") for item in risk_trends
        ])[:3]
        result["risk_window"] = risk_trends[0]["risk_window"] if risk_trends else None
        lead = {1: 48, 2: 24, 3: 4, 4: 0}[index]
        if result["risk_window"] is not None:
            hours = (datetime.fromisoformat(result["risk_window"]["earliest_at"]) - now).total_seconds() / 3600
            lead = min(lead, max(0, hours * 0.75))
        result["intervention_deadline"] = (now + timedelta(hours=lead)).isoformat()
    elif bad:
        result.update(
            fault_category="sensor_error", severity="warning", explanation="A measurement failed a plausibility "
            "or flatline check. The remaining signals do not corroborate an equipment fault.",
            supporting_evidence=[{"signal_id": signal, "reason": reason} for reason, signals in
                                 (("flatlined", quality["flatlined"]), ("implausible", quality["implausible"]))
                                 for signal in signals],
            recommended_intervention="Check the transducer, its wiring and an independent reading.",
            alternative_causes=["Fixed operating value or a sensor configuration problem"],
        )
    elif (len(samples) >= 3 and len(quality["missing"]) <= len(SIGNALS[asset]) / 2
          and (len(latest.residuals) >= 3 or latest.context.get("operating_mode") in IDLE_MODES
               or (latest.context.get("operating_mode") == "startup" and len(latest.residuals) >= 2
                   and any(len(sample.residuals) >= 3 for sample in samples[-3:-1])))):
        if symptoms:
            result["explanation"] = "A sustained deviation needs corroboration from another measurement."
        else:
            context = latest.context
            variation = context.get("weather") == "hot" or context.get("operating_mode") in IDLE_MODES | {"startup"}
            result.update(
                fault_category="normal_operating_variation" if variation else "healthy_operation",
                stage=STAGES[0], severity="normal", health_score=100, evidence_strength="baseline_comparison",
                health_explanation="No sustained deviation from the comparable operating baseline.",
                explanation=("Measurements are consistent with the reported operating conditions."
                             if variation else "Measurements are within expected operating bands."),
            )

    abnormal = safety + symptoms
    if abnormal:
        result["first_abnormal_at"] = min(item["first_seen_at"] for item in abnormal)
        result["timeline"] = [
            {"timestamp": item["first_seen_at"], "event": "abnormality_first_observed", "equipment_id": asset,
             "signal_id": item["signal_id"]} for item in sorted(abnormal, key=lambda item: item["first_seen_at"])
        ]
        for item in symptoms:
            if item["first_seen_at"] != item["last_seen_at"]:
                result["timeline"].append(
                    {"timestamp": item["last_seen_at"], "event": "abnormality_persists", "equipment_id": asset,
                     "signal_id": item["signal_id"], "residual_bands": item["residual_bands"]}
                )
    elif result["fault_category"] == "sensor_error":
        result["first_abnormal_at"] = latest.timestamp.isoformat()
        result["timeline"] = [{"timestamp": latest.timestamp.isoformat(), "event": "sensor_validation_failed",
                               "equipment_id": asset, "signal_id": name} for name in sorted(bad)]
    if last_service is not None:
        result["timeline"].append({"timestamp": last_service["performed_at"].isoformat(),
                                   "event": "maintenance_recorded", "equipment_id": asset})
    result["timeline"].sort(key=lambda item: item["timestamp"])
    return result


def symptoms_by_id(result):
    return {item["signal_id"]: item for item in result["current_symptoms"]}


def close_in_time(timestamp, latest, now):
    return latest is not None and abs((timestamp - latest.timestamp).total_seconds()) <= min(
        300, max(90, 2 * latest.interval_seconds)
    ) and (now - latest.timestamp).total_seconds() <= 3 * latest.interval_seconds


def resolve_dependencies(assets, samples, now):
    """Propose links only when topology, symptom direction and time agree."""
    links = []
    latest = {asset: measurements[-1] for asset, measurements in samples.items() if measurements}
    panel = latest.get("EP-01")
    voltage = panel.measurements.get("voltage") if panel else None
    if (panel and assets["EP-01"]["severity"] == "critical" and is_plausible(voltage, "V") and voltage < 20
            and panel.measurements.get("breaker_status") == "open"):
        candidates = {"LFT-01": ("fault_status", "unpowered"), "CHL-01": ("power_draw", 0),
                      "PMP-02": ("power_draw", 0), "CL-01": ("flow_rate", 0)}
        simultaneous = [asset for asset, (key, expected) in candidates.items()
                        if close_in_time(panel.timestamp, latest.get(asset), now)
                        and latest[asset].measurements.get(key) == expected
                        and latest[asset].context.get("operating_mode") not in IDLE_MODES]
        if len(set(simultaneous) - {"CL-01"}) >= 2:
            support = {"reason": "Panel voltage loss and simultaneous loss of service on multiple supply branches.",
                       "timestamp": panel.timestamp.isoformat(),
                       "equipment_ids": ["EP-01", *simultaneous]}
            panel_result = assets["EP-01"]
            panel_result.update(
                explanation="An interruption of the shared electrical supply is suspected.",
                originating_equipment_id=SUPPLY["id"], affected_equipment_ids=["EP-01", *simultaneous],
                alternative_causes=["A common protective trip or downstream disturbance opened the shared feed"],
                contradictory_evidence=["Supply-side voltage is unavailable, so the upstream location remains uncertain."],
                evidence_strength="corroborated", supporting_evidence=[*panel_result["supporting_evidence"], support],
                operational_consequence="Lift and cooling service can be lost together.",
            )
            links.append({"source": SUPPLY["id"], "target": "EP-01", "kind": "electrical_supply",
                          "evidence": support})
            for asset in simultaneous:
                kind = "indirect_hydraulic_loss" if asset == "CL-01" else "electrical_supply"
                links.append({"source": SUPPLY["id"], "target": asset, "kind": kind, "evidence": support})
                target = assets[asset]
                # Preserve a separate direct fault even if another outage consequence is present.
                if target["severity"] != "critical":
                    signal, observed = candidates[asset]
                    onset = latest[asset].timestamp
                    for earlier in reversed(contiguous_tail(samples[asset])[:-1]):
                        if (earlier.measurements.get(signal) != observed
                                or earlier.context.get("operating_mode") in IDLE_MODES):
                            break
                        onset = earlier.timestamp
                    target.update(
                        fault_category="hydraulic_fault" if asset == "CL-01" else "electrical_fault",
                        originating_equipment_id=SUPPLY["id"], stage="Critical", severity="critical",
                        health_score=None, health_explanation="Loss of service observed during the shared interruption.",
                        explanation="Loss of service is consistent with the shared electrical interruption.",
                        recommended_intervention="Verify plant power restoration and equipment recovery.",
                        first_abnormal_at=onset.isoformat(),
                        current_symptoms=[{"signal_id": signal, "observed": observed,
                                           "first_seen_at": onset.isoformat(),
                                           "last_seen_at": latest[asset].timestamp.isoformat()}],
                        supporting_evidence=[support], evidence_strength="corroborated",
                        intervention_deadline=now.isoformat(),
                        operational_consequence="The equipment cannot deliver its normal service during the interruption.",
                        timeline=[{"event": "loss_of_service_observed", "timestamp": onset.isoformat(),
                                   "equipment_id": asset, "signal_id": signal}],
                    )
            return links

    names = {asset: symptoms_by_id(item) for asset, item in assets.items()}
    pump, loop = names["PMP-02"], names["CL-01"]
    restriction = (
        all(loop.get(key, {}).get("direction") == direction for key, direction in
            (("valve_opening", "high"), ("differential_pressure", "high"), ("flow_rate", "low")))
        and pump.get("differential_pressure", {}).get("direction") == "high"
        and pump.get("rotational_speed", {}).get("direction") == "high"
        and pump.get("vibration", {}).get("residual_bands", 0) < 4
    )
    if restriction and assets["PMP-02"]["severity"] != "critical":
        item = assets["PMP-02"]
        item.update(
            fault_category="hydraulic_fault", component_id=None, originating_equipment_id=None,
            explanation="Pump head and speed rose while circuit flow fell.",
            contradictory_evidence=["Higher pump head and speed with lower shared flow support a circuit restriction."],
            alternative_causes=["Local pump problem or combined pump wear and circuit restriction"],
            recommended_intervention="Verify the circuit restriction and compare pump readings after restoring flow.",
        )
    hydraulic_candidates = [
        ("CL-01", "PMP-02", "flow_rate", "flow_rate", "low", {"valve_opening", "differential_pressure"}),
        ("CL-01", "CHL-01", "flow_rate", "water_flow", "low", {"valve_opening", "differential_pressure"}),
        ("PMP-02", "CHL-01", "flow_rate", "water_flow", "low", {"vibration", "efficiency", "motor_temperature"}),
        ("PMP-02", "CL-01", "flow_rate", "flow_rate", "low", {"vibration", "efficiency", "motor_temperature"}),
        ("CHL-01", "CL-01", "outlet_water_temperature", "supply_water_temperature", "high",
         {"compressor_vibration", "efficiency"}),
    ]
    for source, target, source_signal, target_signal, direction, origin_signature in hydraulic_candidates:
        if source == "CL-01" and not restriction:
            continue
        root, dependent = assets[source], assets[target]
        root_signal, symptom = names[source].get(source_signal), names[target].get(target_signal)
        if (not root_signal or not symptom or root_signal.get("direction") != direction
                or symptom.get("direction") != direction or not origin_signature <= names[source].keys()
                or root["originating_equipment_id"] != source or dependent["severity"] == "critical"
                or dependent["fault_category"] != "hydraulic_fault"):
            continue
        root_time = datetime.fromisoformat(root_signal["first_seen_at"])
        dependent_time = datetime.fromisoformat(symptom["first_seen_at"])
        if abs((root_time - dependent_time).total_seconds()) > 12 * 3600:
            continue
        if any(link["target"] == target or (link["source"] == target and link["target"] == source)
               for link in links):
            continue
        support = {
            "reason": "The same water-side deviation appeared on the connected circuit and the proposed "
            "origin has an additional local signature.",
            "source_signal": source_signal, "affected_signal": target_signal,
            "source_first_seen_at": root_time.isoformat(), "affected_first_seen_at": dependent_time.isoformat(),
        }
        links.append({"source": source, "target": target, "kind": "hydraulic_circuit", "evidence": support})
        root["affected_equipment_ids"].append(target)
        root["supporting_evidence"].append(support)
        dependent.update(originating_equipment_id=source, component_id=None,
                         explanation=f"The water-side deviation may follow the pattern observed at {source}.",
                         recommended_intervention=f"Check the suspected origin at {source}, then verify "
                         "the affected equipment after the cause is addressed.")
        dependent["supporting_evidence"].append(support)
    return links


def incidents_from(assets, links):
    incidents = {}
    for asset, item in assets.items():
        if item["severity"] in {"normal", "unknown"}:
            continue
        origin = item["originating_equipment_id"]
        if item["severity"] == "critical" and item["health_score"] == 0 and origin != SUPPLY["id"]:
            origin = asset
        group = origin or asset
        key = f"{group}:{item['fault_category']}" if group == asset else group
        # Water-side consequences share the root's incident. An independently critical
        # signal keeps its own event and notification.
        if origin in assets and origin != asset:
            key = f"{origin}:{assets[origin]['fault_category']}"
        independent = item["severity"] == "critical" and item["health_score"] == 0
        if independent and group == asset:
            key = f"{asset}:{item['fault_category']}"
        incident = incidents.setdefault(key, {
            "id": key, "originating_equipment_id": origin, "affected_equipment_ids": [],
            "equipment_ids": [], "timeline": [], "dependency_evidence": [], "severity": item["severity"],
        })
        incident["equipment_ids"].append(asset)
        incident["timeline"].extend(item["timeline"])
        if group != asset or group == SUPPLY["id"]:
            incident["affected_equipment_ids"].append(asset)
        grades = ("notice", "warning", "urgent", "critical")
        if grades.index(item["severity"]) > grades.index(incident["severity"]):
            incident["severity"] = item["severity"]
    for item in incidents.values():
        members = set(item["equipment_ids"])
        item["dependency_evidence"] = [link for link in links if link["target"] in members
                                       and link["source"] == item["originating_equipment_id"]]
        item["timeline"].sort(key=lambda event: event["timestamp"])
        transitions = [event["timestamp"] for event in item["timeline"] if event["event"] != "maintenance_recorded"]
        item["first_abnormal_at"] = min(transitions, default=None)
    return list(incidents.values())


def evaluate(samples, now, risk_threshold, history, schedules):
    assets = {asset: diagnose(asset, samples.get(asset, []), now, risk_threshold,
                              history.get(asset, ()), schedules.get(asset))
              for asset in EQUIPMENT}
    links = resolve_dependencies(assets, samples, now)
    for item in assets.values():
        if item["maintenance"] and item["intervention_deadline"]:
            planned = item["maintenance"]["planned_at"]
            item["maintenance"]["schedule_unsuitable"] = planned is not None and (
                datetime.fromisoformat(planned) < now
                or datetime.fromisoformat(planned) + timedelta(minutes=item["maintenance"]["planned_duration_minutes"])
                > datetime.fromisoformat(item["intervention_deadline"])
            )
    return {"as_of": now.isoformat(), "equipment": list(assets.values()), "incidents": incidents_from(assets, links),
            "dependency_relationships": DEPENDENCIES, "suspected_dependency_effects": links}
