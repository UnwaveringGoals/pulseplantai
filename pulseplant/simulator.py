"""Seeded plant simulation. Scenario truth is kept outside telemetry frames."""

from dataclasses import dataclass, field
from datetime import datetime, timedelta
from math import pi, sin, sqrt
from random import Random
from zoneinfo import ZoneInfo

from .catalog import Baselines, EQUIPMENT

LOCAL_TZ = ZoneInfo("Asia/Kuala_Lumpur")
DEMO_START = datetime(2026, 7, 7, tzinfo=LOCAL_TZ)
DEMO_HOURS = 72


@dataclass(frozen=True)
class Scenario:
    label: str
    start: int = 0
    end: int = DEMO_HOURS
    origin: str | None = None
    component: str | None = None
    effects: tuple[str, ...] = ()
    maintenance: str | None = None


SCENARIOS = {
    "main_demo": Scenario("Guided plant maintenance demonstration", 24, 60, "PMP-02", "PMP-02.bearing",
                          ("CHL-01", "CL-01"), "restored"),
    "healthy": Scenario("Healthy operation"),
    "hot_weather": Scenario("Hot weather and high cooling demand", 24, 48),
    "startup_surge": Scenario("Temporary startup surge", 32, 33),
    "pump_bearing": Scenario("Gradual pump bearing deterioration", 8, origin="PMP-02",
                             component="PMP-02.bearing", effects=("CHL-01", "CL-01")),
    "chiller_deterioration": Scenario("Chiller deterioration", 8, origin="CHL-01",
                                     component="CHL-01.compressor", effects=("CL-01",)),
    "loop_blockage": Scenario("Cooling loop blockage", 16, origin="CL-01",
                              component="CL-01.valve", effects=("PMP-02", "CHL-01")),
    "lift_motor": Scenario("Lift motor deterioration", 8, origin="LFT-01",
                           component="LFT-01.motor"),
    "lift_door": Scenario("Lift door deterioration", 8, origin="LFT-01", component="LFT-01.door"),
    "power_interruption": Scenario("Electrical power interruption", 30, 33, "SUPPLY-01",
                                   effects=("EP-01", "LFT-01", "PMP-02", "CHL-01", "CL-01")),
    "sensor_fault": Scenario("Pump vibration sensor fault", 30, 52, "PMP-02", "PMP-02.bearing"),
    "connectivity_interruption": Scenario("Pump connectivity interruption", 30, 38, "PMP-02"),
    "accelerated": Scenario("Accelerated pump deterioration", 24, origin="PMP-02",
                            component="PMP-02.bearing", effects=("CHL-01", "CL-01")),
    "recovery_success": Scenario("Successful maintenance recovery", 8, 48, "PMP-02", "PMP-02.bearing",
                                 ("CHL-01", "CL-01"), "restored"),
    "recovery_failure": Scenario("Unsuccessful maintenance recovery", 8, origin="PMP-02",
                                 component="PMP-02.bearing", effects=("CHL-01", "CL-01"),
                                 maintenance="still_degraded"),
}


@dataclass(frozen=True)
class Conditions:
    heatwave: bool = False
    startup: bool = False
    outage: bool = False
    flatline: bool = False
    disconnected: bool = False
    pump_wear: float = 0.0
    chiller_wear: float = 0.0
    blockage: float = 0.0
    lift_motor_wear: float = 0.0
    lift_door_wear: float = 0.0


@dataclass(frozen=True)
class Frame:
    timestamp: datetime
    interval_seconds: int
    context: dict
    equipment: dict
    # Only the observations are ingested. An absent asset has no packet for this interval.
    synthetic: bool = field(default=True, init=False)


def demo_conditions(key: str, step: int) -> Conditions:
    if key == "main_demo":
        if 12 <= step < 24:
            return Conditions(heatwave=True)
        if 24 <= step < 48:
            return demo_conditions("pump_bearing", step-8)
        if 48 <= step < 60:
            return demo_conditions("accelerated", 40+(step-48)*2)
        return Conditions()
    scenario = SCENARIOS[key]
    if not scenario.start <= step < scenario.end:
        return Conditions()
    progress = (step - scenario.start + 1) / (DEMO_HOURS - scenario.start)
    pump_wear = {
        "pump_bearing": progress,
        "accelerated": min(1.75, 2.5 * progress**1.4),
        "recovery_success": min(1.1, progress * 1.75),
        "recovery_failure": min(1.2, progress * (1.75 if step < 48 else 1.45)),
    }.get(key, 0.0)
    return Conditions(
        heatwave=key == "hot_weather", startup=key == "startup_surge",
        outage=key == "power_interruption", flatline=key == "sensor_fault",
        disconnected=key == "connectivity_interruption", pump_wear=pump_wear,
        chiller_wear=progress if key == "chiller_deterioration" else 0.0,
        blockage=min(0.85, progress * 2) if key == "loop_blockage" else 0.0,
        lift_motor_wear=progress if key == "lift_motor" else 0.0,
        lift_door_wear=progress if key == "lift_door" else 0.0,
    )


def generate(timestamp: datetime, interval_seconds: int, seed: int, base: Baselines,
             conditions: Conditions = Conditions()) -> Frame:
    local = timestamp.astimezone(LOCAL_TZ)
    rng = Random(f"{seed}:{local.isoformat()}:{interval_seconds}")
    local_hour = local.hour + local.minute / 60
    interval_hours = interval_seconds / 3600
    daylight = max(0.0, sin(pi * (local_hour - 6) / 14))
    peak = local.weekday() < 5 and 8 <= local_hour < 18
    occupancy = min(1, max(0.03, (0.32 + 0.45 * daylight if peak else 0.09 + 0.21 * daylight)
                           + rng.uniform(-0.025, 0.025)))
    season = ("northeast_monsoon" if local.month in (11, 12, 1, 2, 3)
              else "southwest_monsoon" if local.month in (5, 6, 7, 8, 9) else "inter_monsoon")
    rainy = Random(f"{seed}:{local.date()}").random() < (0.48 if season == "northeast_monsoon" else 0.29)
    ambient = 25 + 8 * daylight - 2 * rainy + 6 * conditions.heatwave + rng.uniform(-0.4, 0.4)
    humidity = min(98.0, 84 - 23 * daylight + 8 * rainy - 6 * conditions.heatwave)
    demand = min(0.98, 0.20 + 0.46 * occupancy + 0.030 * max(0, ambient - 25))
    powered = 0 if conditions.outage else 1
    if conditions.outage:
        mode = "unpowered"
    elif conditions.startup:
        mode = "startup"
    else:
        mode = "normal" if peak else "setback"

    # A closed chilled-water circuit shares flow. Water-side heat and head determine
    # cooling capacity and hydraulic work. Pump and chiller electrical losses add load.
    pump_wear = conditions.pump_wear
    speed_ratio = powered * min(1.0, 0.42 + 0.56 * demand + 0.15 * conditions.blockage)
    flow = base.pump_flow_m3_h * speed_ratio * (1 - 0.50 * conditions.blockage) / (1 + 0.28 * pump_wear)
    head = base.pump_head_bar * speed_ratio**2 * (1 + 0.75 * conditions.blockage) / (1 + 0.18 * pump_wear)
    pump_efficiency = base.pump_efficiency / (1 + 0.40 * pump_wear + 0.24 * conditions.blockage)
    pump_kw = flow * head / (36 * pump_efficiency) * (1 + 0.24 * conditions.startup)
    suction = base.pump_suction_bar
    supply_temp = (base.chiller_supply_temperature + 2.7 * conditions.chiller_wear
                   + 0.7 * conditions.blockage) if powered else ambient - 2
    requested_rt = base.chiller_capacity_rt * demand
    available_rt = base.chiller_capacity_rt / (1 + 0.30 * conditions.chiller_wear)
    cooling_rt = min(requested_rt, available_rt, flow * 1.163 * 7.5 / 3.517)
    delta_temp = cooling_rt * 3.517 / (1.163 * flow) if flow else 0
    return_temp = supply_temp + delta_temp
    chiller_kw = cooling_rt * base.chiller_efficiency_kw_rt * (
        1 + 0.018 * max(0, ambient - 28) + 0.50 * conditions.chiller_wear + 0.12 * conditions.startup
    )

    # Lift movement and door timing track occupancy. Energy is interval consumption.
    active_share = powered * min(0.8, 0.07 + 0.48 * occupancy)
    lift_speed = powered * base.lift_speed_m_s / (1 + 0.28 * conditions.lift_motor_wear)
    travel_seconds = base.lift_trip_m / lift_speed if lift_speed else 0
    door_open = powered * base.lift_door_seconds * (1 + 0.65 * conditions.lift_door_wear)
    door_close = powered * base.lift_door_seconds * (1.08 + 0.90 * conditions.lift_door_wear)
    cycles = interval_seconds * active_share / (travel_seconds + door_open + door_close) if powered else 0
    lift_kw = base.lift_rated_power_kw * active_share * (
        0.63 + 0.54 * occupancy + 0.41 * conditions.lift_motor_wear + 0.25 * conditions.startup
    )
    voltage = powered * base.line_voltage * (1 + rng.uniform(-0.008, 0.008) - 0.011 * conditions.startup)
    power_factor = powered * (0.94 - 0.02 * conditions.startup - 0.018 * pump_wear)
    panel_kw = powered * (13 + 13 * occupancy) + pump_kw + chiller_kw + lift_kw
    amp_per_kw = 1000 / (sqrt(3) * voltage * power_factor) if powered else 0
    panel_current = panel_kw * amp_per_kw
    pump_vibration = powered * (base.pump_vibration * (0.66 + 0.42 * speed_ratio)
                               + 3.7 * pump_wear + 0.65 * conditions.blockage + rng.uniform(-0.06, 0.06))
    if conditions.flatline:
        pump_vibration = base.pump_vibration

    readings = {
        "LFT-01": {
            "motor_vibration": powered * (base.lift_motor_vibration + 0.4 * occupancy
                                          + 3.3 * conditions.lift_motor_wear + rng.uniform(-0.06, 0.06)),
            "motor_temperature": ambient + 24 * active_share + 15 * conditions.lift_motor_wear,
            "current": lift_kw * amp_per_kw, "power_draw": lift_kw,
            "energy_consumption": lift_kw * interval_hours,
            "passenger_load": 100 * occupancy * powered, "travel_speed": lift_speed,
            "travel_duration": travel_seconds, "door_opening_duration": door_open,
            "door_closing_duration": door_close, "cycle_count": int(cycles + rng.random()),
            "operating_hours": active_share * interval_hours,
            "fault_status": ("unpowered" if not powered else
                             "fault" if max(conditions.lift_door_wear, conditions.lift_motor_wear) > 0.82
                             else "normal"),
        },
        "EP-01": {
            "voltage": voltage, "current": panel_current,
            "frequency": powered * (base.frequency_hz + rng.uniform(-0.04, 0.04)),
            "power_draw": panel_kw, "energy_consumption": panel_kw * interval_hours,
            "panel_temperature": (ambient + (base.panel_base_temperature - 25) * powered
                                  + 0.038 * panel_current),
            "electrical_load": 100 * panel_current / base.panel_capacity_a,
            "power_factor": power_factor, "breaker_status": "closed" if powered else "open",
        },
        "CHL-01": {
            "compressor_vibration": powered * (base.chiller_vibration * (0.72 + 0.52 * demand)
                                               + 2.7 * conditions.chiller_wear + rng.uniform(-0.05, 0.05)),
            "compressor_temperature": ambient + 0.21 * chiller_kw + 13 * conditions.chiller_wear,
            "inlet_water_temperature": return_temp, "outlet_water_temperature": supply_temp,
            "cooling_capacity": cooling_rt, "cooling_demand": 100 * demand, "water_flow": flow,
            "power_draw": chiller_kw, "energy_consumption": chiller_kw * interval_hours,
            "efficiency": chiller_kw / cooling_rt if cooling_rt else None,
        },
        "PMP-02": {
            "vibration": pump_vibration, "motor_temperature": ambient + pump_kw + 13 * pump_wear,
            "current": pump_kw * amp_per_kw, "inlet_pressure": suction, "outlet_pressure": suction + head,
            "differential_pressure": head, "flow_rate": flow,
            "rotational_speed": base.pump_speed_rpm * speed_ratio,
            "power_draw": pump_kw, "energy_consumption": pump_kw * interval_hours,
            "efficiency": 100 * pump_efficiency if powered else None,
            "operating_hours": powered * interval_hours,
        },
        "CL-01": {
            "supply_water_temperature": supply_temp, "return_water_temperature": return_temp,
            "supply_pressure": suction + 0.82 * head, "return_pressure": suction + 0.12 * head,
            "differential_pressure": 0.70 * head, "flow_rate": flow,
            "valve_opening": 100 * min(1.0, (0.27 + 0.66 * demand + 0.27 * conditions.blockage) * powered),
            "leakage_status": "normal",
        },
    }
    if conditions.disconnected:
        del readings["PMP-02"]
    context = {
        "ambient_temperature_c": round(ambient, 2), "humidity_percent": round(humidity, 2),
        "season": season, "weather": "hot" if conditions.heatwave else "rainy" if rainy else "fair",
        "occupancy_percent": round(100 * occupancy, 2), "cooling_demand_percent": round(100 * demand, 2),
        "operating_mode": mode, "load_period": "peak" if peak else "off_peak",
    }
    return Frame(local, interval_seconds, context, {
        asset: {key: round(value, 5) if isinstance(value, float) else value
                for key, value in signals.items()}
        for asset, signals in readings.items()
    })


def demo_frames(key: str, seed: int, base: Baselines):
    """72 hourly samples per run. A startup sample uses a 30-second averaging window."""
    for step in range(DEMO_HOURS):
        conditions = demo_conditions(key, step)
        yield generate(DEMO_START + timedelta(hours=step), 30 if conditions.startup else 3600,
                       seed, base, conditions)


def demo_records(key: str):
    scenario = SCENARIOS[key]
    incidents = []
    maintenance = []
    if scenario.origin:
        incidents.append({
            "equipment_id": scenario.origin,
            "started_at": (DEMO_START + timedelta(hours=scenario.start)).isoformat(),
            "resolved_at": (DEMO_START + timedelta(hours=scenario.end)).isoformat()
            if scenario.end < DEMO_HOURS else None,
            "kind": ("instrumentation" if key == "sensor_fault" else "connectivity"
                     if key == "connectivity_interruption" else "physical"),
            "component_id": scenario.component,
            "consequential_equipment_ids": list(scenario.effects),
            "description": scenario.label,
            "provenance": "synthetic_ground_truth",
        })
    if scenario.maintenance:
        maintenance.append({
            "equipment_id": "PMP-02", "component_id": "PMP-02.bearing",
            "performed_at": (DEMO_START + timedelta(hours=60 if key == "main_demo" else 48)).isoformat(),
            "action": "Service pump bearing and check alignment",
            "outcome": scenario.maintenance, "provenance": "synthetic_ground_truth",
        })
    return incidents, maintenance


def routine_maintenance(before: datetime):
    for day, asset in enumerate(EQUIPMENT, start=4):
        yield {
            "equipment_id": asset,
            "performed_at": (before - timedelta(days=day)).replace(hour=6, minute=0).isoformat(),
            "action": "Routine equipment inspection",
            "outcome": "inspection_completed",
            "provenance": "synthetic",
        }
