"""Stable equipment, component, signal, and dependency definitions."""

from dataclasses import asdict, dataclass


def component(asset, part, signals):
    return {
        "id": f"{asset}.{part}",
        "signals": dict(signals),
    }


def equipment(asset, name, group, parts):
    return {
        "id": asset,
        "name": name,
        "group": group,
        "components": [component(asset, part, signals) for part, signals in parts.items()],
    }


EQUIPMENT = {
    item["id"]: item
    for item in (
        equipment("LFT-01", "Passenger Lift 01", "Lift & Panel", {
            "motor": [("motor_vibration", "mm/s"), ("motor_temperature", "°C"),
                      ("current", "A"), ("power_draw", "kW"), ("energy_consumption", "kWh"),
                      ("operating_hours", "h")],
            "car": [("passenger_load", "%"), ("travel_speed", "m/s"),
                    ("travel_duration", "s"), ("cycle_count", "cycles"), ("fault_status", "state")],
            "door": [("door_opening_duration", "s"), ("door_closing_duration", "s")],
        }),
        equipment("EP-01", "Electrical Panel 01", "Lift & Panel", {
            "busbar": [("voltage", "V"), ("current", "A"), ("frequency", "Hz"),
                       ("power_draw", "kW"), ("energy_consumption", "kWh"),
                       ("electrical_load", "%"), ("power_factor", "ratio")],
            "enclosure": [("panel_temperature", "°C")],
            "breaker": [("breaker_status", "state")],
        }),
        equipment("CHL-01", "HVAC Chiller 01", "Chiller Unit", {
            "compressor": [("compressor_vibration", "mm/s"), ("compressor_temperature", "°C"),
                           ("power_draw", "kW"), ("energy_consumption", "kWh")],
            "evaporator": [("inlet_water_temperature", "°C"), ("outlet_water_temperature", "°C"),
                           ("cooling_capacity", "RT"), ("cooling_demand", "%"),
                           ("water_flow", "m³/h"), ("efficiency", "kW/RT")],
        }),
        equipment("PMP-02", "Chiller Pump 02", "Chiller Unit", {
            "bearing": [("vibration", "mm/s")],
            "motor": [("motor_temperature", "°C"), ("current", "A"), ("rotational_speed", "RPM"),
                      ("power_draw", "kW"), ("energy_consumption", "kWh"), ("operating_hours", "h")],
            "impeller": [("inlet_pressure", "bar"), ("outlet_pressure", "bar"),
                         ("differential_pressure", "bar"), ("flow_rate", "m³/h"), ("efficiency", "%")],
        }),
        equipment("CL-01", "Cooling Loop 01", "Cooling Loop", {
            "pipework": [("supply_water_temperature", "°C"), ("return_water_temperature", "°C"),
                         ("supply_pressure", "bar"), ("return_pressure", "bar"),
                         ("differential_pressure", "bar"), ("flow_rate", "m³/h"),
                         ("leakage_status", "state")],
            "valve": [("valve_opening", "%")],
        }),
    )
}

SIGNALS = {
    asset: {signal: unit for part in item["components"] for signal, unit in part["signals"].items()}
    for asset, item in EQUIPMENT.items()
}

STATES = {
    "fault_status": {"normal", "fault", "unpowered"},
    "breaker_status": {"closed", "open"},
    "leakage_status": {"normal", "leak"},
}

SUPPLY = {"id": "SUPPLY-01", "name": "Shared plant electrical supply", "synthetic": True}
DEPENDENCIES = [
    *({"source": SUPPLY["id"], "target": asset, "kind": "electrical_supply"}
      for asset in ("EP-01", "LFT-01", "CHL-01", "PMP-02")),
    {"source": "CHL-01", "target": "PMP-02", "kind": "hydraulic_flow"},
    {"source": "PMP-02", "target": "CL-01", "kind": "hydraulic_flow"},
    {"source": "CL-01", "target": "CHL-01", "kind": "hydraulic_flow"},
]


@dataclass(frozen=True)
class Baselines:
    """Illustrative plant design inputs. They are tunable, synthetic design values."""

    line_voltage: float = 415
    frequency_hz: float = 50
    panel_capacity_a: float = 350
    panel_base_temperature: float = 32
    lift_motor_vibration: float = 1.7
    lift_rated_power_kw: float = 15
    lift_speed_m_s: float = 1.6
    lift_trip_m: float = 13
    lift_door_seconds: float = 2.2
    chiller_vibration: float = 2.0
    chiller_capacity_rt: float = 180
    chiller_supply_temperature: float = 7
    chiller_efficiency_kw_rt: float = 0.78
    pump_vibration: float = 1.9
    pump_flow_m3_h: float = 115
    pump_speed_rpm: float = 1450
    pump_head_bar: float = 2.8
    pump_suction_bar: float = 1.45
    pump_efficiency: float = 0.73

    def __post_init__(self):
        from math import isfinite

        values = asdict(self)
        for key, value in values.items():
            if type(value) not in (int, float) or not isfinite(value) or value <= 0:
                raise ValueError(f"{key} must be a positive finite number")
        if self.pump_efficiency > 1:
            raise ValueError("pump_efficiency must be a fraction from 0 to 1")
