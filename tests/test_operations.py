import tempfile
import unittest
from datetime import datetime, timedelta
from pathlib import Path

from fastapi.testclient import TestClient

from pulseplant.api import Settings, create_app
from pulseplant.simulator import LOCAL_TZ


class OperationsTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.settings = Settings(Path(directory.name) / "operator.sqlite3")

    def test_monitoring_and_scheduling_use_real_data(self):
        with TestClient(create_app(self.settings), client=("127.0.0.1", 50000)) as api:
            path = "/api/v1/monitoring/PMP-02"
            result = api.get(path, params={"signal": "vibration", "hours": 6}).json()
            self.assertEqual(result["unit"], "mm/s")
            self.assertEqual(len(result["readings"]), 12)
            self.assertTrue(any(item["expected"] is not None and item["observed"] is not None
                                for item in result["points"]))
            self.assertEqual(api.get(path, params={"signal": "fake"}).status_code, 404)
            windows = api.get("/api/v1/maintenance-windows/PMP-02", params={"duration": 90}).json()
            self.assertTrue(windows["windows"])
            selected = windows["windows"][0]
            self.assertEqual(selected["load_period"], "Off-peak")
            self.assertTrue(0 < selected["expected_demand_percent"] < 100)
            self.assertEqual(datetime.fromisoformat(selected["end"]) - datetime.fromisoformat(selected["start"]),
                             timedelta(minutes=90))
            plan = api.put("/api/v1/maintenance-plans/PMP-02",
                           json={"planned_at": selected["start"], "duration_minutes": 90})
            self.assertEqual(plan.status_code, 200)
            self.assertEqual(plan.json()["planned_duration_minutes"], 90)
        with TestClient(create_app(self.settings), client=("127.0.0.1", 50000)) as api:
            analysis = api.get("/api/v1/analysis").json()
            pump = next(item for item in analysis["equipment"] if item["equipment_id"] == "PMP-02")
            self.assertEqual(pump["maintenance"]["planned_at"], selected["start"])

    def test_completion_is_idempotent_and_recovery_waits_for_measurements(self):
        route = "/api/v1/completed-maintenance/PMP-02"
        completion = {"performed_at": datetime.now(LOCAL_TZ).isoformat(), "action": "Replaced bearing"}
        with TestClient(create_app(self.settings), client=("127.0.0.1", 50000)) as api:
            first = api.post(route, json=completion)
            self.assertEqual(first.status_code, 201)
            self.assertEqual(api.post(route, json=completion).json(), first.json())
            self.assertEqual(api.post(route, json=completion | {"action": "Different intervention"}).status_code, 409)
            recovery = api.get("/api/v1/recovery/PMP-02").json()
            self.assertEqual(recovery["status"], "awaiting_comparable_data")
            self.assertIsNone(recovery["energy_change_kwh"])
            self.assertEqual(api.get("/api/v1/recovery/PMP-02", params={"source": "reported_unverified"}).json()["status"],
                             "no_completion")

    def test_replay_recovery_uses_only_observations_available_at_playhead(self):
        with TestClient(create_app(self.settings), client=("127.0.0.1", 50000)) as api:
            for scenario, expected in (("recovery_success", "within_expected_bands"),
                                       ("recovery_failure", "persistent_abnormalities")):
                with self.subTest(scenario=scenario):
                    run = api.post("/api/v1/demo/runs", json={"scenario": scenario, "seed": 27}).json()
                    path = "/api/v1/recovery/PMP-02"
                    early = api.get(path, params={"run_id": run["id"], "at": "2026-07-08T12:00:00+08:00"}).json()
                    self.assertEqual(early["status"], "no_completion")
                    later = api.get(path, params={"run_id": run["id"], "at": "2026-07-09T23:00:00+08:00"}).json()
                    self.assertEqual(later["status"], expected)
                    self.assertGreaterEqual(later["pair_count"], 3)
                    self.assertIsNotNone(later["energy_change_kwh"])
                    self.assertNotIn("outcome", later["record"])
