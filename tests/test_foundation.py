import tempfile
import time
import unittest
from collections import Counter
from datetime import datetime, timedelta
from pathlib import Path

from fastapi.testclient import TestClient

from pulseplant.api import Settings, create_app
from pulseplant.catalog import Baselines, DEPENDENCIES, EQUIPMENT, SIGNALS
from pulseplant.simulator import DEMO_START, LOCAL_TZ, SCENARIOS, demo_frames, demo_records, generate


class SimulatorTests(unittest.TestCase):
    def test_catalog_and_physical_relationships(self):
        base = Baselines()
        frame = generate(DEMO_START, 3600, 42, base)
        self.assertEqual(set(frame.equipment), set(EQUIPMENT))
        self.assertEqual(Counter({asset: len(signals) for asset, signals in SIGNALS.items()}),
                         {"EP-01": 9, "LFT-01": 13, "CHL-01": 10, "PMP-02": 12, "CL-01": 8})
        component_ids = [part["id"] for item in EQUIPMENT.values() for part in item["components"]]
        self.assertEqual(len(set(component_ids)), len(component_ids))
        for asset, measurements in frame.equipment.items():
            self.assertEqual(set(measurements), set(SIGNALS[asset]))
            if "power_draw" in measurements:
                self.assertEqual(measurements["power_draw"], measurements["energy_consumption"])

        chiller, pump, loop = (frame.equipment[asset] for asset in ("CHL-01", "PMP-02", "CL-01"))
        self.assertAlmostEqual(pump["outlet_pressure"] - pump["inlet_pressure"],
                               pump["differential_pressure"], places=4)
        self.assertEqual(chiller["water_flow"], pump["flow_rate"])
        self.assertEqual(chiller["water_flow"], loop["flow_rate"])
        self.assertEqual(chiller["outlet_water_temperature"], loop["supply_water_temperature"])
        self.assertEqual(chiller["inlet_water_temperature"], loop["return_water_temperature"])
        self.assertAlmostEqual(chiller["power_draw"] / chiller["cooling_capacity"], chiller["efficiency"], places=4)
        self.assertEqual({link["target"] for link in DEPENDENCIES if link["source"] == "SUPPLY-01"},
                         {"EP-01", "LFT-01", "CHL-01", "PMP-02"})
        self.assertTrue(all("LFT-01" not in (link["source"], link["target"]) for link in DEPENDENCIES
                            if link["kind"] == "hydraulic_flow"))
        self.assertEqual(frame, generate(DEMO_START, 3600, 42, base))
        self.assertNotEqual(frame, generate(DEMO_START, 3600, 43, base))
        tuned = generate(DEMO_START, 3600, 42, Baselines(pump_flow_m3_h=140))
        self.assertGreater(tuned.equipment["PMP-02"]["flow_rate"], pump["flow_rate"])

    def test_scenario_replays(self):
        replays = {key: list(demo_frames(key, 42, Baselines())) for key in SCENARIOS}
        self.assertTrue(all(len(replay) == 72 for replay in replays.values()))
        healthy = replays["healthy"]
        hot = replays["hot_weather"][38]
        self.assertGreater(hot.context["ambient_temperature_c"], healthy[38].context["ambient_temperature_c"])
        self.assertGreater(hot.context["cooling_demand_percent"], healthy[38].context["cooling_demand_percent"])
        startup = replays["startup_surge"]
        self.assertEqual([index for index, frame in enumerate(startup)
                          if frame.context["operating_mode"] == "startup"], [32])
        self.assertEqual(startup[32].interval_seconds, 30)
        self.assertGreater(startup[32].equipment["PMP-02"]["current"],
                           healthy[32].equipment["PMP-02"]["current"])
        self.assertEqual(healthy[33], startup[33])

        signals = [
            ("pump_bearing", "PMP-02", "vibration"),
            ("accelerated", "PMP-02", "vibration"),
            ("chiller_deterioration", "CHL-01", "compressor_vibration"),
            ("loop_blockage", "CL-01", "valve_opening"),
            ("lift_motor", "LFT-01", "motor_vibration"),
            ("lift_door", "LFT-01", "door_closing_duration"),
        ]
        for scenario, asset, signal in signals:
            with self.subTest(scenario=scenario):
                self.assertGreater(replays[scenario][60].equipment[asset][signal],
                                   healthy[60].equipment[asset][signal])
                self.assertEqual(demo_records(scenario)[0][0]["equipment_id"], asset)

        self.assertLess(replays["loop_blockage"][60].equipment["CHL-01"]["water_flow"],
                        healthy[60].equipment["CHL-01"]["water_flow"])
        self.assertEqual(replays["loop_blockage"][60].equipment["LFT-01"], healthy[60].equipment["LFT-01"])
        power_loss = replays["power_interruption"][30].equipment
        self.assertEqual(power_loss["EP-01"]["breaker_status"], "open")
        self.assertEqual(power_loss["LFT-01"]["fault_status"], "unpowered")
        self.assertEqual(power_loss["PMP-02"]["power_draw"], 0)
        self.assertEqual(power_loss["CL-01"]["flow_rate"], 0)
        self.assertIsNone(power_loss["CHL-01"]["efficiency"])
        fault = replays["sensor_fault"][30:52]
        self.assertEqual(len({frame.equipment["PMP-02"]["vibration"] for frame in fault}), 1)
        self.assertEqual(fault[0].equipment["PMP-02"]["flow_rate"], healthy[30].equipment["PMP-02"]["flow_rate"])
        for step in range(30, 38):
            self.assertNotIn("PMP-02", replays["connectivity_interruption"][step].equipment)
            self.assertEqual(replays["connectivity_interruption"][step].equipment["CL-01"],
                             healthy[step].equipment["CL-01"])
        self.assertIn("PMP-02", replays["connectivity_interruption"][38].equipment)
        self.assertEqual(replays["recovery_success"][60], healthy[60])
        self.assertGreater(replays["recovery_failure"][60].equipment["PMP-02"]["vibration"],
                           healthy[60].equipment["PMP-02"]["vibration"])


class ApiTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.settings = Settings(Path(directory.name) / "test.sqlite3", live_seconds=1)

    def test_history_and_automatic_live_collection_stay_persistent(self):
        endpoint = "/api/v1/telemetry"
        filters = {"equipment_id": "PMP-02", "limit": 1000}
        with TestClient(create_app(self.settings), client=("127.0.0.1", 50000)) as api:
            self.assertEqual(len(api.get("/api/v1/equipment").json()["equipment"]), 5)
            initial = api.get(endpoint, params=filters).json()
            history = [row for row in initial if row["interval_seconds"] == 3600]
            self.assertEqual(len(history), 720)
            span = datetime.fromisoformat(history[0]["timestamp"]) - datetime.fromisoformat(history[-1]["timestamp"])
            self.assertEqual(span, timedelta(hours=719))
            self.assertTrue(initial[0]["timestamp"].endswith("+08:00"))
            self.assertEqual(initial[0]["provenance"], "synthetic")
            self.assertEqual(len(api.get("/api/v1/records").json()["maintenance"]), 5)
            deadline = time.monotonic() + 5
            while time.monotonic() < deadline:
                newest = api.get(endpoint, params={"equipment_id": "PMP-02", "limit": 1}).json()[0]
                if newest["timestamp"] > initial[0]["timestamp"]:
                    break
                time.sleep(0.1)
            else:
                self.fail("No automatically collected sample arrived")
        with TestClient(create_app(self.settings), client=("127.0.0.1", 50000)) as api:
            rows = api.get(endpoint, params=filters).json()
            self.assertIn(newest, rows)
            self.assertEqual(len([row for row in rows if row["interval_seconds"] == 3600]), 720)

    def test_ingestion_is_idempotent_and_atomic(self):
        path = "/api/v1/telemetry"
        with TestClient(create_app(self.settings), client=("127.0.0.1", 50000)) as api:
            stamp = DEMO_START.astimezone(LOCAL_TZ)
            pump = {"equipment_id": "PMP-02", "timestamp": stamp.isoformat(),
                    "interval_seconds": 30, "measurements": {"vibration": 2.1}}
            panel = {**pump, "equipment_id": "EP-01", "measurements": {"voltage": 414}}
            self.assertEqual(api.post(path, json=[pump]).json(),
                             {"inserted": 1, "duplicates": 0, "provenance": "reported_unverified"})
            self.assertEqual(api.post(path, json=[pump]).json()["duplicates"], 1)
            self.assertEqual(api.post(path, json=[panel, {**pump, "measurements": {"vibration": 9}}]).status_code,
                             409)
            all_rows = api.get(path, params={"limit": 5000}).json()
            self.assertEqual([row["equipment_id"] for row in all_rows
                              if row["provenance"] == "reported_unverified"], ["PMP-02"])
            for invalid in ({**pump, "timestamp": "2026-01-01T00:00:00"},
                            {**pump, "measurements": {"voltage": 215}},
                            {**pump, "measurements": {"vibration": True}},
                            {**pump, "scenario": "healthy"},
                            {**pump, "context": {"scenario": "healthy"}}):
                with self.subTest(invalid=invalid):
                    self.assertEqual(api.post(path, json=[invalid]).status_code, 422)

    def test_demo_storage_is_isolated_and_ground_truth_is_separate(self):
        with TestClient(create_app(self.settings), client=("127.0.0.1", 50000)) as api:
            self.assertEqual(len(api.get("/api/v1/demo/scenarios").json()), len(SCENARIOS))
            runs = "/api/v1/demo/runs"
            request = {"scenario": "recovery_success", "seed": 21}
            first = api.post(runs, json=request).json()
            self.assertEqual(first, api.post(runs, json=request).json())
            self.assertNotEqual(first["id"], api.post(runs, json={**request, "seed": 22}).json()["id"])
            run = f"{runs}/{first['id']}"
            rows = api.get(f"{run}/telemetry").json()
            self.assertEqual(len(rows), 360)
            self.assertTrue(all(row["provenance"] == "synthetic" and "scenario" not in row["context"]
                                and "scenario" not in row for row in rows))
            truth = api.get(f"{run}/ground-truth").json()
            self.assertEqual(truth["incidents"][0]["component_id"], "PMP-02.bearing")
            self.assertIn("CHL-01", truth["incidents"][0]["consequential_equipment_ids"])
            self.assertEqual(truth["maintenance"][0]["outcome"], "restored")
            self.assertEqual(api.get("/api/v1/records").json()["incidents"], [])
            outage = api.post(runs, json={"scenario": "connectivity_interruption"}).json()
            missing = api.get(f"{runs}/{outage['id']}/telemetry", params={"equipment_id": "PMP-02"}).json()
            self.assertEqual(len(missing), 64)
            self.assertEqual(api.get(f"{runs}/live/telemetry").status_code, 404)
        with TestClient(create_app(self.settings), client=("127.0.0.1", 50000)) as api:
            self.assertEqual(api.get(f"{run}/ground-truth").json(), truth)
