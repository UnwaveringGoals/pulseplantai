"""Regularized, load-adjusted baselines and sensor checks shared by all assets."""

from dataclasses import dataclass
from datetime import datetime
from math import isfinite

import numpy as np


@dataclass(frozen=True)
class Signal:
    # Residual floor in engineering units and direction of deterioration.
    floor: float
    direction: int = 0
    speed: bool = False


MODELED = {
    "LFT-01": {
        "motor_vibration": Signal(0.24, 1), "motor_temperature": Signal(2.1, 1),
        "current": Signal(1.0, 1), "travel_speed": Signal(0.12, -1),
        "travel_duration": Signal(0.65, 1), "door_opening_duration": Signal(0.22, 1),
        "door_closing_duration": Signal(0.24, 1),
    },
    "EP-01": {
        "voltage": Signal(9), "current": Signal(16, 1), "frequency": Signal(0.32),
        "panel_temperature": Signal(2.5, 1), "power_factor": Signal(0.025, -1),
    },
    "CHL-01": {
        "compressor_vibration": Signal(0.24, 1), "compressor_temperature": Signal(3.0, 1),
        "outlet_water_temperature": Signal(0.52, 1), "cooling_capacity": Signal(7, -1),
        "water_flow": Signal(6, -1), "efficiency": Signal(0.07, 1),
    },
    "PMP-02": {
        "vibration": Signal(0.25, 1, True), "motor_temperature": Signal(2.3, 1),
        "current": Signal(0.9, 1), "differential_pressure": Signal(0.21),
        "flow_rate": Signal(6, -1), "rotational_speed": Signal(58),
        "efficiency": Signal(4.4, -1),
    },
    "CL-01": {
        "supply_water_temperature": Signal(0.52, 1), "return_water_temperature": Signal(0.72, 1),
        "differential_pressure": Signal(0.18), "flow_rate": Signal(6, -1),
        "valve_opening": Signal(5, 1),
    },
}

UNIT_LIMITS = {
    "mm/s": (0, 100), "°C": (-40, 180), "A": (0, 2500), "V": (0, 850),
    "Hz": (0, 70), "bar": (0, 30), "%": (0, 160), "ratio": (0, 1),
    "m/s": (0, 15), "s": (0, 240), "m³/h": (0, 5000), "RPM": (0, 6000),
    "kW/RT": (0, 12), "RT": (0, 5000), "kW": (0, 5000),
    "kWh": (0, 120000), "cycles": (0, 30000), "h": (0, 24),
}

CONTEXT_FIELDS = ("ambient_temperature_c", "humidity_percent", "occupancy_percent",
                  "cooling_demand_percent")
IDLE_MODES = {"off", "standby", "shutdown", "maintenance"}


def is_plausible(value, unit):
    if unit == "state":
        return isinstance(value, str)
    low, high = UNIT_LIMITS[unit]
    return isinstance(value, (int, float)) and isfinite(value) and low <= value <= high


def is_operating(context):
    return context.get("operating_mode") not in IDLE_MODES | {"unpowered"}


def features(row, defaults, season, use_speed):
    context = row["context"]
    ambient, humidity, occupancy, demand = [
        context.get(field, default) for field, default in zip(CONTEXT_FIELDS, defaults)
    ]
    heat = max(ambient - 28, 0)
    values = [ambient, humidity, occupancy, demand, demand**2, heat, demand * heat,
              context.get("load_period") == "peak", context.get("weather") == "rainy",
              season is not None and context.get("season") == season]
    if use_speed:
        rpm = row["measurements"].get("rotational_speed")
        values.append(rpm if is_plausible(rpm, "RPM") else 1450 * (0.42 + 0.56 * demand / 100))
    return values


@dataclass
class Fit:
    signal: Signal
    defaults: tuple
    season: str | None
    center: np.ndarray
    scale: np.ndarray
    intercept: float
    weights: np.ndarray
    residual_band: float
    samples: int

    def predict(self, row):
        raw = np.asarray(features(row, self.defaults, self.season, self.signal.speed))
        return self.intercept + float(((raw - self.center) / self.scale) @ self.weights)


def train_baselines(rows_by_asset, signal_units):
    bank = {}
    for asset, specs in MODELED.items():
        rows = [row for row in rows_by_asset.get(asset, ())
                if all(name in row["context"] for name in CONTEXT_FIELDS)
                and row["context"].get("operating_mode") in {"normal", "setback"}]
        if len(rows) < 60:
            continue
        defaults = tuple(float(np.median([row["context"][name] for row in rows])) for name in CONTEXT_FIELDS)
        # One month cannot teach an annual cycle. Only include a season contrast if
        # the training window contains meaningful observations on both sides.
        season = rows[0]["context"].get("season")
        same_season = sum(row["context"].get("season") == season for row in rows)
        if min(same_season, len(rows) - same_season) < 96:
            season = None
        for name, spec in specs.items():
            eligible = [row for row in rows if is_plausible(row["measurements"].get(name),
                                                           signal_units[asset][name])]
            if len(eligible) < 60:
                continue
            matrix = np.asarray([features(row, defaults, season, spec.speed) for row in eligible], dtype=float)
            target = np.asarray([row["measurements"][name] for row in eligible], dtype=float)
            split = len(target) * 4 // 5
            center = matrix[:split].mean(axis=0)
            scale = matrix[:split].std(axis=0)
            scale[scale < 0.001] = 1
            standardized = (matrix - center) / scale
            training = standardized[:split]
            intercept = float(target[:split].mean())
            weights = np.linalg.solve(training.T @ training + np.eye(training.shape[1]) * 0.15,
                                      training.T @ (target[:split] - intercept))
            calibration = np.abs(target[split:] - intercept - standardized[split:] @ weights)
            band = max(spec.floor, float(np.quantile(calibration, 0.97)) * 1.4)
            bank[asset, name] = Fit(spec, defaults, season, center, scale, intercept, weights, band, len(eligible))
    return bank


@dataclass(frozen=True)
class Sample:
    timestamp: datetime
    interval_seconds: int
    context: dict
    measurements: dict
    residuals: dict


def score_samples(rows_by_asset, bank, signal_units):
    """Map raw observations to directional residuals measured in calibrated bands."""
    result = {}
    for asset, rows in rows_by_asset.items():
        samples = []
        last_mode = None
        for row in rows:
            residuals = {}
            context = row["context"]
            mode = context.get("operating_mode")
            transition = mode == "startup" or last_mode in IDLE_MODES | {"unpowered"}
            context_complete = all(name in context for name in CONTEXT_FIELDS)
            if is_operating(context) and context_complete:
                for name, spec in MODELED[asset].items():
                    model = bank.get((asset, name))
                    value = row["measurements"].get(name)
                    if model is None or not is_plausible(value, signal_units[asset][name]):
                        continue
                    # Protect a brief startup-current transient without disabling
                    # explicit safety evidence or other sensors.
                    if transition and name in {"current", "power_factor", "voltage", "rotational_speed", "efficiency"}:
                        continue
                    expected = model.predict(row)
                    difference = (value - expected) / model.residual_band
                    magnitude = difference * spec.direction if spec.direction else abs(difference)
                    residuals[name] = (float(value), expected, magnitude, model.residual_band)
            samples.append(Sample(datetime.fromisoformat(row["timestamp"]), row["interval_seconds"],
                                  context, row["measurements"], residuals))
            last_mode = mode
        result[asset] = samples
    return result
