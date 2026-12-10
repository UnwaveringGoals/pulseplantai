import csv
import io
import tempfile
import unittest
from dataclasses import replace
from datetime import datetime, timedelta
from pathlib import Path
from unittest.mock import patch
from urllib.error import URLError

from fastapi.testclient import TestClient

from pulseplant.api import Settings, create_app
from pulseplant.catalog import Baselines
from pulseplant.intelligence import Intelligence
from pulseplant.simulator import LOCAL_TZ
from pulseplant.store import Store
from pulseplant.transmit import endpoint, main, packet_batch


class TransmissionTests(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.addCleanup(self.folder.cleanup)
        self.token = "local-test-credential-" + "x"*32
        self.settings = Settings(Path(self.folder.name)/"network.sqlite3", ingest_token=self.token)

    def test_ingestion_auth_metadata_and_engine_update(self):
        with TestClient(create_app(self.settings), client=("198.51.100.2", 1234)) as api:
            stamp = datetime.now(LOCAL_TZ)
            packets = []
            for seconds in (120, 90, 60, 30, 0):
                batch = packet_batch(stamp-timedelta(seconds=seconds), 30, 42, Baselines(), "pump_bearing", 38)
                packets.extend(batch)
            route = "/api/v1/telemetry"
            self.assertEqual(api.post(route, json=packets).status_code, 401)
            self.assertEqual(api.post(route, json=packets, headers={"Authorization": "Bearer invalid"}).status_code, 401)
            headers = {"Authorization": "Bearer "+self.token, "X-PulsePlant-Simulation": "pump_bearing",
                       "X-PulsePlant-Network": "5g_hotspot"}
            accepted = api.post(route, json=packets, headers=headers)
            self.assertEqual(accepted.status_code, 200, accepted.text)
            self.assertEqual(accepted.json()["inserted"], 25)
            source = {"source": "reported_unverified"}
            snapshot = api.get("/api/v1/analysis", params=source).json()
            pump = next(item for item in snapshot["equipment"] if item["equipment_id"] == "PMP-02")
            self.assertEqual(pump["fault_category"], "mechanical_deterioration")
            self.assertNotIn("simulation_label", str(snapshot))
            connection = api.get("/api/v1/connectivity", params=source).json()
            self.assertEqual(connection["status"], "live")
            self.assertIsNotNone(connection["last_received_at"])
            self.assertIsNone(connection["network_type_verified"])
            self.assertEqual(connection["equipment"][0]["transport_metadata"]["network_type_reported"], "5g_hotspot")
            duplicate = api.post(route, json=packets, headers=headers)
            self.assertEqual(duplicate.json()["duplicates"], 25)
            store = Store(self.settings.database)
            engine = Intelligence(store, self.settings)
            engine.train_live(720)
            stale = engine.refresh_live(stamp+timedelta(seconds=95), "reported_unverified")
            pump = next(item for item in stale["equipment"] if item["equipment_id"] == "PMP-02")
            self.assertEqual(pump["fault_category"], "connectivity_interruption")
            self.assertEqual(pump["last_known_condition"]["fault_category"], "mechanical_deterioration")
            again = engine.refresh_live(stamp+timedelta(seconds=120), "reported_unverified")
            self.assertEqual(next(item for item in again["equipment"] if item["equipment_id"] == "PMP-02")["last_known_condition"],
                             pump["last_known_condition"])
            resumed_at=stamp+timedelta(seconds=125)
            resumed=packet_batch(resumed_at,30,42,Baselines(),"pump_bearing",38)
            self.assertEqual(api.post(route,json=resumed,headers=headers).status_code,200)
            reconnected=engine.refresh_live(resumed_at,"reported_unverified")
            restored=next(item for item in reconnected["equipment"] if item["equipment_id"]=="PMP-02")
            self.assertNotEqual(restored["fault_category"],"connectivity_interruption")
            self.assertEqual(restored["last_observed_at"],resumed_at.isoformat())

    def test_remote_ingestion_is_disabled_without_a_credential(self):
        settings = replace(self.settings, ingest_token=None)
        with TestClient(create_app(settings), client=("198.51.100.2", 1234)) as api:
            body = packet_batch(datetime.now(LOCAL_TZ), 15, 42, Baselines(), "healthy", 0)
            self.assertEqual(api.post("/api/v1/telemetry", json=body).status_code, 503)

    def test_exports_cover_operational_records_and_units_without_credentials(self):
        with TestClient(create_app(self.settings), client=("127.0.0.1", 1234)) as api:
            run = api.post("/api/v1/demo/runs", json={"scenario": "pump_bearing", "seed": 27}).json()
            params = {"run_id": run["id"], "at": "2026-07-08T11:00:00+08:00", "kind": "all"}
            result = api.get("/api/v1/exports", params=params)
            self.assertEqual(result.status_code, 200, result.text)
            data = result.json()
            self.assertEqual(len(data["data"]), 9)
            self.assertEqual(data["units_by_equipment"]["PMP-02"]["vibration"], "mm/s")
            self.assertTrue(data["data"]["incident_timelines"])
            self.assertEqual(data["metadata"]["simulation_label"], "Gradual pump bearing deterioration")
            self.assertNotIn(self.token, result.text)
            csv_response = api.get("/api/v1/exports", params=params | {"format": "csv", "kind": "predictions"})
            rows = list(csv.DictReader(io.StringIO(csv_response.content.decode("utf-8-sig"))))
            self.assertTrue(any(row["section"] == "predictions" and row["equipment_id"] == "PMP-02" for row in rows))
            self.assertTrue(any(row["section"] == "signal_units" and row["value"] == "mm/s" for row in rows))
            self.assertIn("attachment", csv_response.headers["content-disposition"])
            self.assertEqual(api.get("/api/v1/exports", params={"kind": "credentials"}).status_code, 422)

    def test_transmitter_uses_shared_generator_and_stops_on_network_failure(self):
        self.assertEqual(endpoint("https://plant.example/"), "https://plant.example/api/v1/telemetry")
        for url in ("http://plant.example", "https://key@plant.example", "https://plant.example?token=secret"):
            with self.assertRaises(ValueError):
                endpoint(url)
        with patch.dict("os.environ", {"PULSEPLANT_INGEST_TOKEN": self.token}), patch(
            "pulseplant.transmit.transmit", side_effect=URLError("unavailable")
        ) as transmit, patch("sys.stdout", new_callable=io.StringIO), patch("sys.stderr", new_callable=io.StringIO) as errors:
            self.assertEqual(main(["--backend-url", "https://plant.example", "--count", "3"]), 1)
            self.assertEqual(transmit.call_count, 1)
            self.assertNotIn(self.token, errors.getvalue())
