"""Evidence-selected educational interventions and explainable task ranking."""

from datetime import datetime, timedelta

FAMILIES = {
    "pump": (
        "Pump bearing and drive assessment",
        "Compare vibration at matched speed using an independent instrument.",
        "Inspect alignment, bearing condition and lubrication records after approved isolation.",
        "If wear is confirmed, have qualified personnel plan bearing service and alignment using the manufacturer procedure.",
        "Check vibration, temperature, efficiency and shared flow at matched demand.",
        "Reduced vibration and temperature with restored hydraulic efficiency are expected if the suspected wear is confirmed.",
    ),
    "chiller": (
        "Chiller compressor assessment",
        "Compare compressor vibration, temperature and kW/RT at matched cooling demand.",
        "Review compressor condition and heat-transfer performance with the approved service team.",
        "Apply the manufacturer-approved service plan only after the compressor or heat-transfer fault is confirmed.",
        "Check compressor vibration, supply temperature and efficiency at matched cooling load.",
        "Supply temperature and energy intensity should return toward the contextual baseline.",
    ),
    "hydraulic": (
        "Hydraulic restriction investigation",
        "Compare flow, valve indication and differential pressure across the connected circuit.",
        "Verify valve position and inspect accessible strainers under approved isolation.",
        "If a restriction is confirmed, restore valve operation or clean the affected strainer using approved procedures.",
        "Compare circuit flow, pressure and water temperatures under equivalent demand.",
        "Restored circulation should reduce excess head and improve delivered cooling.",
    ),
    "lift": (
        "Lift drive and door investigation",
        "Compare motor vibration and travel performance, or door opening and closing times.",
        "Have authorised lift personnel inspect the drive, guides or door mechanism indicated by the evidence.",
        "Service the confirmed drive or door issue under the lift manufacturer's approved procedure and access controls.",
        "Check repeated travel and door cycles at comparable passenger load.",
        "Cycle times and vibration should approach the healthy baseline before service restoration.",
    ),
    "electrical": (
        "Electrical supply investigation",
        "Review source voltage, protective events and simultaneous losses on connected equipment.",
        "Qualified electrical personnel verify the source and protective-device condition using site procedures.",
        "Correct the confirmed source or protective issue only after the responsible engineer approves the intervention.",
        "Verify voltage and frequency stability and controlled recovery of connected plant services.",
        "Stable supply and restored connected services are the expected observations.",
    ),
    "sensor": (
        "Sensor integrity investigation",
        "Compare the flagged signal with an independent reading and neighbouring valid sensors.",
        "Inspect accessible sensor wiring, mounting, configuration and calibration records.",
        "Recalibrate or replace the confirmed faulty transducer under the approved instrument procedure.",
        "Verify signal variation and agreement with independent readings before using it for equipment diagnosis.",
        "Valid measurements should replace flatline or implausible readings without assuming a mechanical repair.",
    ),
    "connectivity": (
        "Telemetry path investigation",
        "Check last packet times and compare the missing stream with connected equipment.",
        "Inspect transmitter power and communications status using approved access.",
        "Restore the confirmed telemetry path or transmitter fault through the responsible support team.",
        "Verify sustained current packets and review equipment condition from restored measurements.",
        "A fresh, continuous stream should restore diagnostic evidence.",
    ),
}


def interventions(d):
    category = d["fault_category"]
    if category in {"healthy_operation", "normal_operating_variation", "insufficient_evidence"}:
        return []
    family = ("sensor" if category == "sensor_error" else "connectivity" if category == "connectivity_interruption"
              else "electrical" if category == "electrical_fault" else "hydraulic" if category == "hydraulic_fault"
              else {"PMP-02": "pump", "CHL-01": "chiller", "LFT-01": "lift"}.get(d["equipment_id"], "hydraulic"))
    title, measurement, inspection, repair, verify, expectation = FAMILIES[family]
    result = []
    for key, duration, label in (("verify", 30, "Independent condition verification"),
                                 ("service", 120 if family in {"lift", "chiller"} else 90, title)):
        result.append({
            "id": f"{family}-{key}", "family": family, "title": label,
            "duration_minutes": duration, "duration_basis": "Provisional planning allowance",
            "estimated_cost": None, "cost_basis": "Site estimate required",
            "urgency": d["severity"], "why": d["explanation"],
            "prerequisites": ["Confirm the diagnostic findings with independent evidence",
                              "Qualified personnel, safe access and site-approved isolation",
                              "Engineering approval and manufacturer procedure before corrective work"],
            "operational_impact": d["operational_consequence"] or "Coordinate service access with plant operation.",
            "expected_improvement": expectation,
            "stages": [
                {"title": "Locate the evidence", "text": d["explanation"], "view": 0},
                {"title": "Reveal the inspection assembly",
                 "text": measurement + " The selected housing becomes transparent for illustrative internal inspection; no isolation or repair has been performed.", "view": 1},
                {"title": "Inspect supported components",
                 "text": inspection + (" Analytical focus: " + d["component_id"] + "." if d["component_id"] else " Precise component localisation is not established; inspect the equipment generally."), "view": 2},
                {"title": "Review the proposed intervention",
                 "text": repair if key == "service" else "Record the independent results and confirm or reject the suspected fault before proposing corrective work.", "view": 2},
                {"title": "Restore assembly and verify recovery",
                 "text": verify + " Require completed maintenance records and sustained comparable measurements. " + expectation + " Retain confirmed findings and recheck trends after service.", "view": 0},
            ],
        })
    return result


def rank_tasks(snapshot):
    now = datetime.fromisoformat(snapshot["as_of"])
    tasks = []
    criticality = {"EP-01": 1.0, "LFT-01": .9, "CHL-01": .8, "PMP-02": .8, "CL-01": .7}
    grades = {"unknown": 0, "normal": 0, "notice": 1, "warning": 2, "urgent": 3, "critical": 4}
    for d in snapshot["equipment"]:
        if not interventions(d):
            continue
        consequential = bool(d["originating_equipment_id"] and d["originating_equipment_id"] != d["equipment_id"])
        deadline = d["intervention_deadline"]
        hours = max(0, (datetime.fromisoformat(deadline) - now).total_seconds()/3600) if deadline else None
        rate = max(0, (d["deterioration_rate"] or {}).get("residual_bands_per_day", 0))
        risk = d["risk_window"]
        factors = {
            "severity": 9 * grades[d["severity"]], "deterioration_rate": min(12, rate),
            "deadline": 16 * max(0, 1-hours/48) if hours is not None else 0,
            "risk_window": 12 if risk and risk["status"] == "threshold_reached" else 6 if risk else 0,
            "equipment_criticality": 8*criticality[d["equipment_id"]],
            "downstream_impact": min(12, 4*len(d["affected_equipment_ids"])),
            "no_registered_redundancy": 5, "consequential_adjustment": -10 if consequential else 0,
        }
        tasks.append({"equipment_id": d["equipment_id"], "score": round(max(0,min(100,sum(factors.values()))),1),
                      "factors": factors, "role": "affected" if consequential else "suspected_origin",
                      "originating_equipment_id": d["originating_equipment_id"],
                      "intervention_deadline": deadline, "risk_window": risk,
                      "proposed_action": d["recommended_intervention"]})
    tasks.sort(key=lambda t: -t["score"])
    return [dict(task, rank=index+1) for index, task in enumerate(tasks)]
