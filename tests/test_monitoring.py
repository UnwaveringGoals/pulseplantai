import tempfile
import unittest
from datetime import datetime, timedelta
from pathlib import Path

from fastapi.testclient import TestClient

from pulseplant.api import Settings, create_app
from pulseplant.catalog import Baselines, SIGNALS
from pulseplant.simulator import LOCAL_TZ, generate
from pulseplant.timeseries import chart_observations


class ChartTests(unittest.TestCase):
    def row(self, hour, interval, value):
        return {"timestamp": (datetime(2026,7,7,tzinfo=LOCAL_TZ)+timedelta(hours=hour)).isoformat(),
                "interval_seconds":interval,"measurements":{"vibration":value}}

    def test_interval_transition_and_actual_outage_are_distinct(self):
        rows=[self.row(0,3600,2),self.row(1.4,15,2.1),self.row(1.405,15,2.2)]
        _,gaps=chart_observations(rows,"vibration",720)
        self.assertEqual(gaps,[])
        rows.append(self.row(8,15,2.4))
        observations,gaps=chart_observations(rows,"vibration",720)
        self.assertEqual(len(gaps),1)
        self.assertEqual(gaps[0]["resumed_at"],rows[-1]["timestamp"])
        self.assertIn(rows[-2],observations)

    def test_downsampling_preserves_extremes_and_missing_readings(self):
        rows=[self.row(i/3600,1,value) for i,value in enumerate((1,7,2,None,2,1))]
        sampled,_=chart_observations(rows,"vibration",60)
        values=[row["measurements"]["vibration"] for row in sampled]
        self.assertIn(7,values)
        self.assertIn(None,values)
        self.assertEqual(sampled[0],rows[0])
        self.assertEqual(sampled[-1],rows[-1])

    def test_all_equipment_readings_have_units_and_availability_reasons(self):
        with tempfile.TemporaryDirectory() as directory,TestClient(
            create_app(Settings(Path(directory)/"audit.sqlite3")),client=("127.0.0.1",1234)
        ) as api:
            for asset,signals in SIGNALS.items():
                result=api.get("/api/v1/monitoring/"+asset).json()
                self.assertEqual({row["id"]:row["unit"] for row in result["readings"]},signals)
                self.assertTrue(result["last_updated"].endswith("+08:00"))
                self.assertTrue(result["maintenance_history"])
                for row in result["readings"]:
                    if row["expected"] is None:
                        self.assertTrue(row["baseline_reason"])
            now=datetime.now(LOCAL_TZ)-timedelta(seconds=1)
            packets=[]
            for stamp,interval,energy in ((now-timedelta(hours=1),3600,12),(now,15,.05)):
                frame=generate(stamp,interval,42,Baselines())
                packets.append({"equipment_id":"PMP-02","timestamp":stamp.isoformat(),"interval_seconds":interval,
                                "context":frame.context,"measurements":frame.equipment["PMP-02"]|{"energy_consumption":energy}})
            self.assertEqual(api.post("/api/v1/telemetry",json=packets).status_code,200)
            trend=api.get("/api/v1/monitoring/PMP-02",params={"source":"reported_unverified","signal":"energy_consumption"}).json()
            self.assertEqual(trend["gaps"],[])
            self.assertEqual(trend["chart_unit"],"kWh/h")
            self.assertEqual([point["observed"] for point in trend["points"]],[12,12])
            raw=next(row for row in trend["readings"] if row["id"]=="energy_consumption")
            self.assertEqual(raw["observed"],.05)
