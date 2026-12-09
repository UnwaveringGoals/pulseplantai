"""Local API for querying and ingesting PulsePlant equipment telemetry."""

import asyncio
import hashlib
import json
import logging
import os
import sqlite3
from contextlib import asynccontextmanager
from dataclasses import asdict, dataclass, field
from datetime import datetime, timedelta
from pathlib import Path
from typing import Annotated, Literal

from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.responses import FileResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from pydantic import AwareDatetime, BaseModel, ConfigDict, Field

from .catalog import DEPENDENCIES, EQUIPMENT, SUPPLY, Baselines
from .intelligence import Intelligence
from .operations import setup_operations
from .connectivity import require_ingestion_access, receipt_metadata, connectivity_status
from .simulator import (
    DEMO_HOURS, DEMO_START, LOCAL_TZ, SCENARIOS, demo_frames, demo_records, generate,
)
from .store import IngestionConflict, Packet, Store, encode

LOGGER = logging.getLogger(__name__)
HISTORY_HOURS = 30 * 24
DEMO_MODEL_VERSION = 1
ObservationSource = Literal["synthetic", "reported_unverified"]


@dataclass(frozen=True)
class Settings:
    database: Path
    seed: int = 42
    live_seconds: int = 15
    baselines: Baselines = field(default_factory=Baselines)
    risk_threshold: float = 5.5
    ingest_token: str | None = field(default=None, repr=False)

    def __post_init__(self):
        if not 1 <= self.live_seconds <= 3600:
            raise ValueError("PULSEPLANT_LIVE_SECONDS must be between 1 and 3600")
        if not -(2**31) <= self.seed < 2**31:
            raise ValueError("PULSEPLANT_SEED must be a signed 32-bit integer")
        if not 2 <= self.risk_threshold <= 30:
            raise ValueError("PULSEPLANT_RISK_THRESHOLD must be between 2 and 30 residual bands")
        if self.ingest_token is not None and (len(self.ingest_token) < 32 or any(char.isspace() for char in self.ingest_token)):
            raise ValueError("PULSEPLANT_INGEST_TOKEN must contain at least 32 non-whitespace characters")

    @classmethod
    def from_environment(cls):
        baseline_path = os.getenv("PULSEPLANT_BASELINES")
        values = json.loads(Path(baseline_path).read_text(encoding="utf-8")) if baseline_path else {}
        return cls(
            database=Path(os.getenv("PULSEPLANT_DB", "work/pulseplant.sqlite3")),
            seed=int(os.getenv("PULSEPLANT_SEED", "42")),
            live_seconds=int(os.getenv("PULSEPLANT_LIVE_SECONDS", "15")),
            baselines=Baselines(**values),
            risk_threshold=float(os.getenv("PULSEPLANT_RISK_THRESHOLD", "5.5")),
            ingest_token=os.getenv("PULSEPLANT_INGEST_TOKEN") or None,
        )


class DemoRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    scenario: str
    seed: int | None = Field(default=None, strict=True, ge=-(2**31), lt=2**31)
    fresh_session: bool = False


class MaintenancePlan(BaseModel):
    model_config = ConfigDict(extra="forbid")

    planned_at: AwareDatetime
    duration_minutes: int = Field(default=60, ge=15, le=480)


def create_app(settings: Settings | None = None):
    settings = settings or Settings.from_environment()
    store = Store(settings.database)
    intelligence = Intelligence(store, settings)

    def write_current_frame():
        now = datetime.now(LOCAL_TZ)
        store.write_live(generate(now, settings.live_seconds, settings.seed, settings.baselines))

    def initialize():
        store.setup()
        before = datetime.now(LOCAL_TZ).replace(minute=0, second=0, microsecond=0)
        frames = (
            generate(before - timedelta(hours=hours), 3600, settings.seed, settings.baselines)
            for hours in range(HISTORY_HOURS, 0, -1)
        )
        store.seed_history(frames, before)
        intelligence.train_live(HISTORY_HOURS)
        write_current_frame()
        refresh_analysis()

    def refresh_analysis():
        now = datetime.now(LOCAL_TZ)
        intelligence.refresh_live(now, "synthetic")
        intelligence.refresh_live(now, "reported_unverified")

    def collect_current_frame():
        write_current_frame()
        refresh_analysis()

    async def collect(stop):
        while not stop.is_set():
            try:
                await asyncio.wait_for(stop.wait(), timeout=settings.live_seconds)
            except TimeoutError:
                try:
                    await asyncio.to_thread(collect_current_frame)
                except (sqlite3.Error, IngestionConflict):
                    LOGGER.exception("Live telemetry collection failed")

    @asynccontextmanager
    async def lifespan(_app):
        await asyncio.to_thread(initialize)
        stop = asyncio.Event()
        task = asyncio.create_task(collect(stop))
        try:
            yield
        finally:
            stop.set()
            await task

    api = FastAPI(title="PulsePlant AI", version="0.3.0", lifespan=lifespan)

    def require_demo(run_id):
        metadata = store.dataset(run_id)
        if metadata is None or metadata["mode"] != "demo":
            raise HTTPException(404, "Demo run not found")
        return metadata

    def read_telemetry(dataset, equipment_id, before, limit):
        if equipment_id is not None and equipment_id not in EQUIPMENT:
            raise HTTPException(404, "Equipment not found")
        return store.telemetry(dataset, equipment_id, before, limit)

    @api.get("/api/v1/equipment")
    def equipment():
        return {
            "timezone": LOCAL_TZ.key,
            "equipment": store.equipment(),
            "supply_nodes": [SUPPLY],
            "dependencies": DEPENDENCIES,
            "synthetic_baselines": asdict(settings.baselines),
        }

    @api.post("/api/v1/telemetry")
    def ingest(request: Request, packets: Annotated[list[Packet], Field(min_length=1, max_length=500)]):
        require_ingestion_access(request, settings.ingest_token)
        metadata = receipt_metadata(request)
        received_at = datetime.now(LOCAL_TZ)
        if any(packet.timestamp > received_at + timedelta(minutes=5) for packet in packets):
            raise HTTPException(422, "Measurement timestamps are more than five minutes in the future")
        try:
            inserted = store.ingest(packets, received_at, metadata)
        except IngestionConflict as exc:
            raise HTTPException(409, str(exc)) from exc
        except (OverflowError, ValueError) as exc:
            raise HTTPException(422, "Packet timestamp or measurement is out of range") from exc
        if inserted:
            try:
                intelligence.refresh_live(datetime.now(LOCAL_TZ), "reported_unverified")
            except sqlite3.Error:
                LOGGER.exception("Reported packet stored; the next collection will retry analysis")
        return {"inserted": inserted, "duplicates": len(packets) - inserted,
                "provenance": "reported_unverified"}

    @api.get("/api/v1/connectivity")
    def connectivity(source: ObservationSource = "synthetic"):
        return connectivity_status(store, source, datetime.now(LOCAL_TZ))

    @api.get("/api/v1/telemetry")
    def telemetry(equipment_id: str | None = None, before: AwareDatetime | None = None,
                  limit: Annotated[int, Query(ge=1, le=5000)] = 100):
        return read_telemetry("live", equipment_id, before, limit)

    @api.get("/api/v1/records")
    def records():
        return store.records("live")

    @api.get("/api/v1/analysis")
    def analysis(source: ObservationSource = "synthetic"):
        snapshot = store.analysis_snapshot("live", source)
        return snapshot if snapshot is not None else intelligence.refresh_live(datetime.now(LOCAL_TZ), source)

    @api.get("/api/v1/notifications")
    def notifications(source: ObservationSource = "synthetic",
                      after: Annotated[int, Query(ge=0)] = 0,
                      limit: Annotated[int, Query(ge=1, le=500)] = 100):
        return store.analysis_notifications("live", source, after, limit)

    @api.put("/api/v1/maintenance-plans/{equipment_id}")
    def maintenance_plan(equipment_id: str, plan: MaintenancePlan, source: ObservationSource = "synthetic"):
        if equipment_id not in EQUIPMENT:
            raise HTTPException(404, "Equipment not found")
        store.set_maintenance_plan("live", source, equipment_id, plan.planned_at, plan.duration_minutes)
        snapshot = intelligence.refresh_live(datetime.now(LOCAL_TZ), source)
        return next(item["maintenance"] for item in snapshot["equipment"] if item["equipment_id"] == equipment_id) or {
            "planned_at": plan.planned_at.astimezone(LOCAL_TZ).isoformat(), "schedule_unsuitable": None,
        }

    @api.get("/api/v1/demo/scenarios")
    def scenarios():
        return [{"id": key, "label": item.label} for key, item in SCENARIOS.items()]

    @api.post("/api/v1/demo/runs")
    def start_demo(request: DemoRequest):
        scenario = SCENARIOS.get(request.scenario)
        if scenario is None:
            raise HTTPException(404, "Demo scenario not found")
        seed = settings.seed if request.seed is None else request.seed
        signature = encode([DEMO_MODEL_VERSION, request.scenario, seed, asdict(settings.baselines)])
        run_id = hashlib.sha256(signature.encode()).hexdigest()[:24]
        if request.fresh_session:
            import uuid
            run_id = uuid.uuid4().hex[:24]
        metadata = {
            "id": run_id, "mode": "demo", "provenance": "synthetic",
            "scenario": request.scenario, "label": scenario.label, "seed": seed,
            "start": DEMO_START.isoformat(), "duration_hours": DEMO_HOURS,
            "reference_baselines": asdict(settings.baselines),
            "presenter_session": request.fresh_session,
            "created_at": datetime.now(LOCAL_TZ).isoformat() if request.fresh_session else None,
        }
        incidents, maintenance = demo_records(request.scenario)
        if request.fresh_session:
            maintenance = []
        store.write_demo(run_id, metadata, demo_frames(request.scenario, seed, settings.baselines),
                         incidents, maintenance)
        intelligence.replay(run_id)
        return metadata

    @api.get("/api/v1/demo/runs/{run_id}/telemetry")
    def demo_telemetry(run_id: str, equipment_id: str | None = None,
                       before: AwareDatetime | None = None,
                       limit: Annotated[int, Query(ge=1, le=5000)] = 500):
        require_demo(run_id)
        return read_telemetry(run_id, equipment_id, before, limit)

    @api.get("/api/v1/demo/runs/{run_id}/ground-truth")
    def demo_truth(run_id: str):
        return {"demo": require_demo(run_id), **store.records(run_id)}

    @api.get("/api/v1/demo/runs/{run_id}/analysis")
    def demo_analysis(run_id: str, at: AwareDatetime | None = None):
        metadata = require_demo(run_id)
        if at is not None:
            start = datetime.fromisoformat(metadata["start"])
            if not start <= at < start + timedelta(hours=metadata["duration_hours"]):
                raise HTTPException(422, "Analysis time is outside the demo run")
            return intelligence.at_demo_time(run_id, at.astimezone(LOCAL_TZ))
        intelligence.replay(run_id)
        return store.analysis_snapshot(run_id, "synthetic")

    @api.get("/api/v1/demo/runs/{run_id}/notifications")
    def demo_notifications(run_id: str, after: Annotated[int, Query(ge=0)] = 0,
                           limit: Annotated[int, Query(ge=1, le=500)] = 100):
        require_demo(run_id)
        intelligence.replay(run_id)
        return store.analysis_notifications(run_id, "synthetic", after, limit)

    api.include_router(setup_operations(store, intelligence, require_demo))
    frontend = Path(__file__).resolve().parents[1] / "frontend" / "dist"
    if (frontend / "assets").is_dir():
        api.mount("/assets", StaticFiles(directory=frontend / "assets"), name="dashboard-assets")

    @api.get("/", include_in_schema=False)
    def dashboard():
        entry = frontend / "index.html"
        return FileResponse(entry, headers={"Cache-Control": "no-cache"}) if entry.is_file() else RedirectResponse("/docs")

    return api
