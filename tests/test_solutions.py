import tempfile
import unittest
from pathlib import Path

from fastapi.testclient import TestClient
from pulseplant.api import Settings, create_app
from pulseplant.simulator import generate, LOCAL_TZ
from pulseplant.catalog import Baselines
from datetime import datetime,timedelta


class SolutionTests(unittest.TestCase):
    def test_distinct_evidence_based_guides_and_normal_suppression(self):
        with tempfile.TemporaryDirectory() as folder, TestClient(create_app(Settings(Path(folder)/"plant.sqlite3")), client=("127.0.0.1", 50000)) as api:
            for scenario, asset, family in (("pump_bearing","PMP-02","pump"),
                                             ("chiller_deterioration","CHL-01","chiller"),
                                             ("loop_blockage","CL-01","hydraulic"),
                                             ("sensor_fault","PMP-02","sensor")):
                run=api.post("/api/v1/demo/runs",json={"scenario":scenario,"seed":27}).json()
                stamp="2026-07-08T14:00:00+08:00" if scenario=="sensor_fault" else "2026-07-09T07:00:00+08:00"
                response=api.get("/api/v1/solutions",params={"run_id":run["id"],"at":stamp})
                self.assertEqual(response.status_code,200,response.text)
                options=response.json()["interventions"][asset]
                self.assertEqual(len(options),2)
                self.assertEqual(options[0]["family"],family)
                self.assertEqual(len(options[0]["stages"]),5)
                self.assertIsNone(options[0]["estimated_cost"])
                tasks=response.json()["tasks"]
                self.assertEqual([task["score"] for task in tasks],sorted([task["score"] for task in tasks],reverse=True))
            normal=api.get("/api/v1/solutions").json()
            self.assertTrue(all(not options for options in normal["interventions"].values()))

    def test_work_order_requires_current_evidence(self):
        with tempfile.TemporaryDirectory() as folder, TestClient(create_app(Settings(Path(folder)/"plant.sqlite3")), client=("127.0.0.1", 50000)) as api:
            response=api.post("/api/v1/work-orders",json={"equipment_id":"PMP-02","intervention_id":"pump-service"})
            self.assertEqual(response.status_code,409)
            self.assertEqual(api.get("/api/v1/solutions").json()["work_orders"],[])

    def test_work_order_inspection_and_approved_completion_persist(self):
        with tempfile.TemporaryDirectory() as folder, TestClient(create_app(Settings(Path(folder)/"plant.sqlite3")), client=("127.0.0.1", 50000)) as api:
            now=datetime.now(LOCAL_TZ)
            packets=[]
            for seconds in (120,90,60,30,0):
                frame=generate(now-timedelta(seconds=seconds),30,42,Baselines())
                packets.append({"equipment_id":"PMP-02","timestamp":frame.timestamp.isoformat(),
                                "interval_seconds":30,"context":frame.context,
                                "measurements":frame.equipment["PMP-02"]|{"vibration":5+seconds*.001,"motor_temperature":65,"efficiency":50}})
            self.assertEqual(api.post("/api/v1/telemetry",json=packets).status_code,200)
            source={"source":"reported_unverified"}
            order=api.post("/api/v1/work-orders",params=source,json={"equipment_id":"PMP-02","intervention_id":"pump-service"}).json()
            body={"inspection_findings":"Independent vibration confirms wear","confirmed_fault":"Bearing wear",
                  "completion_action":"Approved bearing service completed","engineering_approved":False}
            route="/api/v1/work-orders/"+order["id"]
            self.assertEqual(api.put(route,params=source,json=body).status_code,422)
            self.assertEqual(api.put(route,params=source,json=body|{"engineering_approved":True}).json()["status"],"completed")
            stored=api.get("/api/v1/solutions",params=source).json()["work_orders"][0]
            self.assertEqual(stored["confirmed_fault"],"Bearing wear")
            self.assertEqual(api.get("/api/v1/recovery/PMP-02",params=source).json()["status"],"awaiting_comparable_data")
