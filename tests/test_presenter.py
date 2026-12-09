import tempfile
import unittest
from pathlib import Path

from fastapi.testclient import TestClient

from pulseplant.api import Settings, create_app


class PresenterTests(unittest.TestCase):
    def test_isolated_session_schedule_escalation_and_recovery(self):
        with tempfile.TemporaryDirectory() as folder, TestClient(
            create_app(Settings(Path(folder)/"presenter.sqlite3")), client=("127.0.0.1",1234)
        ) as api:
            request={"scenario":"main_demo","seed":27,"fresh_session":True}
            run=api.post("/api/v1/demo/runs",json=request).json()
            other=api.post("/api/v1/demo/runs",json=request).json()
            self.assertNotEqual(run["id"],other["id"])
            path="/api/v1/demo/runs/"+run["id"]
            at="2026-07-08T06:00:00+08:00"
            windows=api.get("/api/v1/maintenance-windows/PMP-02",params={"run_id":run["id"],"at":at,"duration":90}).json()
            self.assertTrue(windows["windows"])
            body={"equipment_id":"PMP-02","kind":"schedule","at":at,"planned_at":windows["windows"][0]["start"],"duration_minutes":90}
            self.assertEqual(api.post(path+"/actions",json=body).status_code,422)
            self.assertEqual(api.post(path+"/actions",json=body|{"approved":True}).status_code,200)
            advanced=api.get(path+"/analysis",params={"at":"2026-07-09T05:00:00+08:00"}).json()
            pump=next(d for d in advanced["equipment"] if d["equipment_id"]=="PMP-02")
            self.assertTrue(pump["maintenance"]["schedule_unsuitable"])
            action={"equipment_id":"PMP-02","kind":"completion","at":"2026-07-09T12:00:00+08:00",
                    "approved":True,"findings":"Simulated bearing inspection and approved service"}
            self.assertEqual(api.post(path+"/actions",json=action).status_code,200)
            recovery=api.get("/api/v1/recovery/PMP-02",params={"run_id":run["id"],"at":"2026-07-09T22:00:00+08:00"}).json()
            self.assertEqual(recovery["status"],"within_expected_bands")
            other_recovery=api.get("/api/v1/recovery/PMP-02",params={"run_id":other["id"],"at":"2026-07-09T22:00:00+08:00"}).json()
            self.assertEqual(other_recovery["status"],"no_completion")
