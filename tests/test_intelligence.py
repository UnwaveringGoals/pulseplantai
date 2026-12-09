import tempfile
import unittest
from datetime import datetime, timedelta
from pathlib import Path

from fastapi.testclient import TestClient

from pulseplant.api import Settings, create_app
from pulseplant.catalog import SIGNALS, Baselines
from pulseplant.diagnostics import evaluate
from pulseplant.learning import score_samples, train_baselines
from pulseplant.simulator import DEMO_START, LOCAL_TZ, demo_frames, generate


def observations(frames):
    result = {asset: [] for asset in SIGNALS}
    for frame in frames:
        for asset, values in frame.equipment.items():
            result[asset].append({
                "timestamp": frame.timestamp.isoformat(), "interval_seconds": frame.interval_seconds,
                "context": frame.context.copy(), "measurements": values.copy(),
            })
    return result


def get_asset(snapshot, asset):
    return next(item for item in snapshot["equipment"] if item["equipment_id"] == asset)


class DiagnosticTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.base = Baselines()
        history = observations(generate(DEMO_START - timedelta(hours=hour), 3600, 42, cls.base)
                               for hour in range(720, 0, -1))
        cls.models = train_baselines(history, SIGNALS)

    def assess(self, scenario, hour, *, seed=27, modify=None, extra=None, maintenance=None):
        raw = observations(list(demo_frames(scenario, seed, self.base))[:hour + 1])
        if modify:
            modify(raw)
        now = DEMO_START + timedelta(hours=hour) + (extra or timedelta())
        return evaluate(score_samples(raw, self.models, SIGNALS), now, 5.5, maintenance or {}, {})

    def test_normal_heat_and_startup_do_not_alert_but_direct_warning_still_does(self):
        for key, hour in (("healthy", 40), ("hot_weather", 38), ("startup_surge", 32)):
            with self.subTest(scenario=key):
                snapshot = self.assess(key, hour)
                self.assertEqual(snapshot["incidents"], [])
                self.assertTrue(all(item["stage"] == "Healthy" for item in snapshot["equipment"]))
        between_samples = self.assess("startup_surge", 32, extra=timedelta(minutes=15))
        self.assertEqual(between_samples["incidents"], [])

        def high_temperature(raw):
            raw["EP-01"][-1]["measurements"]["panel_temperature"] = 100

        critical = get_asset(self.assess("startup_surge", 32, modify=high_temperature), "EP-01")
        self.assertEqual(critical["stage"], "Critical")
        self.assertEqual(critical["fault_category"], "electrical_fault")

    def test_quality_failures_and_sparse_input_do_not_become_equipment_faults(self):
        flat = get_asset(self.assess("sensor_fault", 42), "PMP-02")
        self.assertEqual(flat["fault_category"], "sensor_error")
        self.assertIn("vibration", flat["data_quality"]["flatlined"])
        self.assertIsNone(flat["component_id"])
        stale = get_asset(self.assess("connectivity_interruption", 37), "PMP-02")
        self.assertEqual(stale["fault_category"], "connectivity_interruption")
        self.assertIsNone(stale["health_score"])

        def invalidate(raw):
            raw["PMP-02"][-1]["measurements"]["motor_temperature"] = 920
            for row in raw["PMP-02"][-5:]:
                row["measurements"].pop("vibration")

        invalid = get_asset(self.assess("healthy", 40, modify=invalidate), "PMP-02")
        self.assertEqual(invalid["fault_category"], "sensor_error")
        self.assertIn("motor_temperature", invalid["data_quality"]["implausible"])
        self.assertIn("vibration", invalid["data_quality"]["missing"])
        self.assertIn("vibration", invalid["data_quality"]["stale"])

        def partial(raw):
            for index, row in enumerate(raw["LFT-01"]):
                row["context"] = {}
                row["measurements"] = {"motor_vibration": 7 + 0.01 * index}

        unsupported = get_asset(self.assess("healthy", 40, modify=partial), "LFT-01")
        self.assertEqual(unsupported["fault_category"], "insufficient_evidence")
        self.assertIsNone(unsupported["component_id"])

    def test_progression_and_dependency_evidence_are_derived_from_measurements(self):
        early = get_asset(self.assess("pump_bearing", 22), "PMP-02")
        self.assertEqual(early["fault_category"], "mechanical_deterioration")
        self.assertEqual(early["risk_window"]["status"], "projected")
        self.assertGreaterEqual(early["deterioration_rate"]["residual_bands_per_day"], 0.1)
        self.assertLessEqual(early["intervention_deadline"], early["risk_window"]["earliest_at"])
        self.assertIn("uncertainty", early["risk_window"])
        later = self.assess("pump_bearing", 60)
        pump = get_asset(later, "PMP-02")
        self.assertLess(pump["health_score"], early["health_score"])
        self.assertEqual(pump["component_id"], "PMP-02.bearing")
        self.assertEqual(set(pump["affected_equipment_ids"]), {"CHL-01", "CL-01"})
        incident = next(item for item in later["incidents"] if item["originating_equipment_id"] == "PMP-02")
        self.assertEqual(incident["timeline"], sorted(incident["timeline"], key=lambda item: item["timestamp"]))
        self.assertTrue(incident["dependency_evidence"])

        loop = self.assess("loop_blockage", 55)
        self.assertEqual(get_asset(loop, "PMP-02")["originating_equipment_id"], "CL-01")
        self.assertIsNone(get_asset(loop, "CL-01")["component_id"])
        self.assertEqual(get_asset(loop, "LFT-01")["stage"], "Healthy")
        chiller = get_asset(self.assess("chiller_deterioration", 55), "CHL-01")
        self.assertIn("CL-01", chiller["affected_equipment_ids"])
        for scenario, component in (("lift_motor", "LFT-01.motor"), ("lift_door", "LFT-01.door")):
            self.assertEqual(get_asset(self.assess(scenario, 55), "LFT-01")["component_id"], component)

    def test_supply_fault_is_grouped_alongside_independent_critical_fault(self):
        def independent_leak(raw):
            raw["CL-01"][-1]["measurements"]["leakage_status"] = "leak"

        snapshot = self.assess("power_interruption", 31, modify=independent_leak)
        self.assertEqual(len(snapshot["incidents"]), 2)
        outage = next(item for item in snapshot["incidents"] if item["originating_equipment_id"] == "SUPPLY-01")
        self.assertEqual(set(outage["affected_equipment_ids"]), {"EP-01", "LFT-01", "CHL-01", "PMP-02"})
        leak = next(item for item in snapshot["incidents"] if item["originating_equipment_id"] == "CL-01")
        self.assertEqual(leak["severity"], "critical")
        self.assertEqual(get_asset(snapshot, "CL-01")["fault_category"], "hydraulic_fault")

    def test_maintenance_restarts_trend_without_using_outcome(self):
        maintenance = {"PMP-02": [{"performed_at": DEMO_START + timedelta(hours=48),
                                   "action": "Bearing inspection and replacement"}]}
        success = get_asset(self.assess("recovery_success", 62, maintenance=maintenance), "PMP-02")
        failure = get_asset(self.assess("recovery_failure", 62, maintenance=maintenance), "PMP-02")
        self.assertEqual(success["stage"], "Healthy")
        self.assertEqual(failure["stage"], "Severe")
        self.assertGreaterEqual(failure["first_abnormal_at"], maintenance["PMP-02"][0]["performed_at"].isoformat())
        self.assertTrue(any(event["event"] == "maintenance_recorded" for event in failure["timeline"]))


class IntelligenceApiTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.settings = Settings(Path(directory.name) / "analysis.sqlite3")

    def test_demo_api_notifies_progress_and_persists_results(self):
        with TestClient(create_app(self.settings), client=("127.0.0.1", 50000)) as api:
            run = api.post("/api/v1/demo/runs", json={"scenario": "pump_bearing", "seed": 27}).json()
            path = f"/api/v1/demo/runs/{run['id']}"
            early = api.get(path + "/analysis",
                            params={"at": (DEMO_START + timedelta(hours=22)).isoformat()}).json()
            self.assertEqual(get_asset(early, "PMP-02")["risk_window"]["status"], "projected")
            self.assertEqual(early["analysis_provenance"], "analytical_estimate")
            self.assertNotIn("scenario", early)
            notifications = api.get(path + "/notifications").json()
            for reason in ("detected", "new_symptoms", "risk_increased"):
                self.assertTrue(any(reason in note["reasons"] for note in notifications))
            page = api.get(path + "/notifications", params={"after": notifications[0]["notification_id"]}).json()
            self.assertEqual(page, notifications[1:])
            self.assertEqual(api.get("/api/v1/notifications").json(), [])
        with TestClient(create_app(self.settings), client=("127.0.0.1", 50000)) as api:
            self.assertEqual(api.get(path + "/notifications").json(), notifications)

    def test_reported_telemetry_triggers_live_schedule_alert_without_synthetic_mixing(self):
        endpoint = "/api/v1/maintenance-plans/PMP-02"
        with TestClient(create_app(self.settings), client=("127.0.0.1", 50000)) as api:
            now = datetime.now(LOCAL_TZ).replace(microsecond=0)
            plan = {"planned_at": (now + timedelta(days=5)).isoformat()}
            source = {"source": "reported_unverified"}
            self.assertEqual(api.put(endpoint, params=source, json=plan).status_code, 200)
            observations = []
            for seconds in (120, 90, 60, 30, 0):
                frame = generate(now - timedelta(seconds=seconds), 30, 33, Baselines())
                pump = frame.equipment["PMP-02"] | {
                    "vibration": 3.5 + 0.004 * seconds, "motor_temperature": 60, "efficiency": 54,
                }
                observations.append({"equipment_id": "PMP-02", "timestamp": frame.timestamp.isoformat(),
                                     "context": frame.context, "measurements": pump, "interval_seconds": 30})
            result = api.post("/api/v1/telemetry", json=observations)
            self.assertEqual(result.status_code, 200, result.text)
            snapshot = api.get("/api/v1/analysis", params=source).json()
            self.assertEqual(get_asset(snapshot, "PMP-02")["fault_category"], "mechanical_deterioration")
            self.assertTrue(get_asset(snapshot, "PMP-02")["maintenance"]["schedule_unsuitable"])
            self.assertEqual(get_asset(snapshot, "CHL-01")["fault_category"], "insufficient_evidence")
            notes = api.get("/api/v1/notifications", params=source).json()
            self.assertEqual(len(notes), 1)
            self.assertIn("schedule_unsuitable", notes[0]["reasons"])
            self.assertEqual(api.post("/api/v1/telemetry", json=observations).json()["duplicates"], 5)
            self.assertEqual(api.get("/api/v1/notifications", params=source).json(), notes)
