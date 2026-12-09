"""SQLite persistence and the shared ingestion contract."""

import json
import sqlite3
from contextlib import contextmanager
from pathlib import Path
from typing import Annotated, Literal

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, StrictFloat, model_validator

from .catalog import EQUIPMENT, SIGNALS, STATES
from .simulator import Frame, LOCAL_TZ, routine_maintenance


class OperatingContext(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False, strict=True)

    ambient_temperature_c: float | None = None
    humidity_percent: float | None = Field(default=None, ge=0, le=100)
    season: str | None = Field(default=None, max_length=64)
    weather: str | None = Field(default=None, max_length=64)
    occupancy_percent: float | None = Field(default=None, ge=0, le=100)
    cooling_demand_percent: float | None = Field(default=None, ge=0, le=100)
    operating_mode: str | None = Field(default=None, max_length=32)
    load_period: Literal["peak", "off_peak"] | None = None


class Packet(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)

    equipment_id: str
    timestamp: AwareDatetime
    interval_seconds: Annotated[int, Field(strict=True, ge=1, le=86400)]
    context: OperatingContext = Field(default_factory=OperatingContext)
    measurements: dict[str, StrictFloat | str | None] = Field(min_length=1)

    @model_validator(mode="after")
    def check_equipment_signals(self):
        allowed = SIGNALS.get(self.equipment_id)
        if allowed is None:
            raise ValueError(f"Unknown equipment {self.equipment_id}")
        for signal, value in self.measurements.items():
            if signal not in allowed:
                raise ValueError(f"Unknown signal {signal} for {self.equipment_id}")
            if value is None:
                continue
            if signal in STATES:
                if value not in STATES[signal]:
                    raise ValueError(f"{signal} must use one of {sorted(STATES[signal])}")
            elif not isinstance(value, (float, int)):
                raise ValueError(f"{signal} must be numeric")
        return self


SCHEMA = """
CREATE TABLE IF NOT EXISTS equipment (
    id TEXT PRIMARY KEY,
    metadata TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS datasets (
    id TEXT PRIMARY KEY,
    metadata TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS telemetry (
    dataset_id TEXT NOT NULL REFERENCES datasets(id),
    equipment_id TEXT NOT NULL REFERENCES equipment(id),
    timestamp TEXT NOT NULL,
    provenance TEXT NOT NULL,
    interval_seconds INTEGER NOT NULL,
    context TEXT NOT NULL,
    measurements TEXT NOT NULL,
    PRIMARY KEY (dataset_id, equipment_id, timestamp, provenance)
);
CREATE INDEX IF NOT EXISTS telemetry_by_time
ON telemetry (dataset_id, timestamp DESC, equipment_id, provenance);
CREATE TABLE IF NOT EXISTS incidents (
    dataset_id TEXT NOT NULL REFERENCES datasets(id),
    happened_at TEXT NOT NULL,
    equipment_id TEXT NOT NULL,
    details TEXT NOT NULL,
    PRIMARY KEY (dataset_id, happened_at, equipment_id)
);
CREATE TABLE IF NOT EXISTS maintenance (
    dataset_id TEXT NOT NULL REFERENCES datasets(id),
    happened_at TEXT NOT NULL,
    equipment_id TEXT NOT NULL REFERENCES equipment(id),
    details TEXT NOT NULL,
    PRIMARY KEY (dataset_id, happened_at, equipment_id)
);
CREATE TABLE IF NOT EXISTS analysis_snapshots (
    dataset_id TEXT NOT NULL REFERENCES datasets(id),
    provenance TEXT NOT NULL,
    snapshot TEXT NOT NULL,
    PRIMARY KEY (dataset_id, provenance)
);
CREATE TABLE IF NOT EXISTS work_orders (
    id TEXT PRIMARY KEY,
    provenance TEXT NOT NULL,
    details TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS telemetry_receipts (
    equipment_id TEXT NOT NULL REFERENCES equipment(id),
    timestamp TEXT NOT NULL,
    received_at TEXT NOT NULL,
    metadata TEXT NOT NULL,
    PRIMARY KEY (equipment_id, timestamp)
);
CREATE TABLE IF NOT EXISTS analysis_notifications (
    id INTEGER PRIMARY KEY,
    dataset_id TEXT NOT NULL REFERENCES datasets(id),
    provenance TEXT NOT NULL,
    event TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS notifications_by_source
ON analysis_notifications (dataset_id, provenance, id);
CREATE TABLE IF NOT EXISTS maintenance_plans (
    dataset_id TEXT NOT NULL REFERENCES datasets(id),
    provenance TEXT NOT NULL,
    equipment_id TEXT NOT NULL REFERENCES equipment(id),
    planned_at TEXT NOT NULL,
    duration_minutes INTEGER NOT NULL DEFAULT 60,
    PRIMARY KEY (dataset_id, provenance, equipment_id)
);
"""


class IngestionConflict(Exception):
    """That equipment, timestamp and provenance already have different contents."""


def encode(value):
    return json.dumps(value, sort_keys=True, allow_nan=False, separators=(",", ":"))


class Store:
    def __init__(self, path: Path):
        self.path = path

    @contextmanager
    def connect(self):
        connection = sqlite3.connect(self.path, timeout=15)
        connection.row_factory = sqlite3.Row
        try:
            connection.execute("PRAGMA foreign_keys = ON")
            with connection:
                yield connection
        finally:
            connection.close()

    def setup(self):
        self.path.parent.mkdir(parents=True, exist_ok=True)
        with self.connect() as db:
            db.execute("PRAGMA journal_mode = WAL")
            db.executescript(SCHEMA)
            if "duration_minutes" not in {row["name"] for row in db.execute("PRAGMA table_info(maintenance_plans)")}:
                db.execute("ALTER TABLE maintenance_plans ADD COLUMN duration_minutes INTEGER NOT NULL DEFAULT 60")
            db.executemany(
                "INSERT INTO equipment VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET metadata = excluded.metadata",
                [(asset, encode(item)) for asset, item in EQUIPMENT.items()],
            )
            db.execute("INSERT OR IGNORE INTO datasets VALUES (?, ?)", ("live", encode({"mode": "live"})))

    def ingest(self, packets: list[Packet], received_at=None, metadata=None):
        with self.connect() as db:
            count = self._write_packets(db, "live", "reported_unverified", packets)
            if received_at is not None:
                db.executemany(
                    "INSERT OR IGNORE INTO telemetry_receipts VALUES (?, ?, ?, ?)",
                    [(packet.equipment_id, packet.timestamp.astimezone(LOCAL_TZ).isoformat(timespec="microseconds"),
                      received_at.isoformat(), encode(metadata or {})) for packet in packets],
                )
            return count

    def receipts(self):
        with self.connect() as db:
            return [dict(row) | {"metadata": json.loads(row["metadata"])}
                    for row in db.execute("SELECT * FROM telemetry_receipts ORDER BY timestamp")]

    @staticmethod
    def _write_packets(db, dataset, provenance, packets):
        inserted = 0
        for packet in packets:
            key = (dataset, packet.equipment_id,
                   packet.timestamp.astimezone(LOCAL_TZ).isoformat(timespec="microseconds"), provenance)
            body = (packet.interval_seconds, encode(packet.context.model_dump(exclude_none=True)),
                    encode(packet.measurements))
            result = db.execute(
                "INSERT INTO telemetry VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING", key + body
            )
            if result.rowcount == 1:
                inserted += 1
                continue
            existing = db.execute(
                """SELECT interval_seconds, context, measurements FROM telemetry
                   WHERE dataset_id = ? AND equipment_id = ? AND timestamp = ? AND provenance = ?""",
                key,
            ).fetchone()
            if tuple(existing) != body:
                raise IngestionConflict(f"Conflicting packet for {packet.equipment_id} at {key[2]}")
        return inserted

    def write_live(self, frame: Frame):
        with self.connect() as db:
            self._write_frames(db, "live", (frame,))

    def seed_history(self, frames, before):
        with self.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            row = db.execute("SELECT metadata FROM datasets WHERE id = 'live'").fetchone()
            if json.loads(row["metadata"]).get("history_seeded"):
                return
            self._write_frames(db, "live", frames)
            self._write_records(db, "live", (), routine_maintenance(before))
            db.execute("UPDATE datasets SET metadata = ? WHERE id = 'live'",
                       (encode({"mode": "live", "history_seeded": True}),))

    def write_demo(self, dataset, metadata, frames, incidents, maintenance):
        with self.connect() as db:
            result = db.execute("INSERT OR IGNORE INTO datasets VALUES (?, ?)", (dataset, encode(metadata)))
            if result.rowcount == 1:
                self._write_frames(db, dataset, frames)
                self._write_records(db, dataset, incidents, maintenance)

    def _write_frames(self, db, dataset, frames):
        for frame in frames:
            packets = [
                Packet(equipment_id=asset, timestamp=frame.timestamp, interval_seconds=frame.interval_seconds,
                       context=frame.context, measurements=values)
                for asset, values in frame.equipment.items()
            ]
            self._write_packets(db, dataset, "synthetic", packets)

    @staticmethod
    def _write_records(db, dataset, incidents, maintenance):
        for table, time_key, records in (("incidents", "started_at", incidents),
                                         ("maintenance", "performed_at", maintenance)):
            db.executemany(
                f"INSERT INTO {table} VALUES (?, ?, ?, ?)",
                [(dataset, record[time_key], record["equipment_id"], encode(record)) for record in records],
            )

    def equipment(self):
        with self.connect() as db:
            rows = db.execute("SELECT metadata FROM equipment ORDER BY id").fetchall()
        return [json.loads(row["metadata"]) for row in rows]

    def dataset(self, dataset):
        with self.connect() as db:
            row = db.execute("SELECT metadata FROM datasets WHERE id = ?", (dataset,)).fetchone()
        return json.loads(row["metadata"]) if row else None

    def telemetry(self, dataset, asset, before, limit):
        clauses = ["dataset_id = ?"]
        params = [dataset]
        if asset is not None:
            clauses.append("equipment_id = ?")
            params.append(asset)
        if before is not None:
            clauses.append("timestamp < ?")
            params.append(before.astimezone(LOCAL_TZ).isoformat(timespec="microseconds"))
        with self.connect() as db:
            rows = db.execute(
                f"""SELECT equipment_id, timestamp, provenance, interval_seconds, context, measurements
                    FROM telemetry WHERE {' AND '.join(clauses)}
                    ORDER BY timestamp DESC, equipment_id, provenance LIMIT ?""",
                (*params, limit),
            ).fetchall()
        return [dict(row) | {"context": json.loads(row["context"]), "measurements": json.loads(row["measurements"])}
                for row in rows]

    def records(self, dataset):
        with self.connect() as db:
            incidents = db.execute("SELECT details FROM incidents WHERE dataset_id = ? ORDER BY happened_at",
                                   (dataset,)).fetchall()
            maintenance = db.execute("SELECT details FROM maintenance WHERE dataset_id = ? ORDER BY happened_at",
                                     (dataset,)).fetchall()
        return {"incidents": [json.loads(row["details"]) for row in incidents],
                "maintenance": [json.loads(row["details"]) for row in maintenance]}

    def analysis_observations(self, dataset, provenance, at=None, *, reference=False, limit=512):
        """Read one provenance and equipment stream at a time, in event order."""
        result = {}
        order = "ASC" if reference else "DESC"
        with self.connect() as db:
            for asset in EQUIPMENT:
                clauses = ["dataset_id = ?", "equipment_id = ?", "provenance = ?"]
                params = [dataset, asset, provenance]
                if reference:
                    clauses.append("interval_seconds = 3600")
                if at is not None:
                    clauses.append("timestamp <= ?")
                    params.append(at.astimezone(LOCAL_TZ).isoformat(timespec="microseconds"))
                rows = db.execute(
                    f"""SELECT timestamp, interval_seconds, context, measurements FROM telemetry
                        WHERE {' AND '.join(clauses)} ORDER BY timestamp {order} LIMIT ?""",
                    (*params, limit),
                ).fetchall()
                if not reference:
                    rows.reverse()
                result[asset] = [
                    dict(row) | {"context": json.loads(row["context"]),
                                 "measurements": json.loads(row["measurements"])}
                    for row in rows
                ]
        return result

    def analysis_snapshot(self, dataset, provenance):
        with self.connect() as db:
            row = db.execute(
                "SELECT snapshot FROM analysis_snapshots WHERE dataset_id = ? AND provenance = ?",
                (dataset, provenance),
            ).fetchone()
        return json.loads(row["snapshot"]) if row else None

    def save_analysis(self, dataset, provenance, snapshot, events, *, replace_demo_events=False):
        with self.connect() as db:
            db.execute(
                """INSERT INTO analysis_snapshots VALUES (?, ?, ?)
                   ON CONFLICT(dataset_id, provenance) DO UPDATE SET snapshot = excluded.snapshot""",
                (dataset, provenance, encode(snapshot)),
            )
            if replace_demo_events:
                db.execute("DELETE FROM analysis_notifications WHERE dataset_id = ? AND provenance = ?",
                           (dataset, provenance))
            db.executemany(
                "INSERT INTO analysis_notifications (dataset_id, provenance, event) VALUES (?, ?, ?)",
                [(dataset, provenance, encode(event)) for event in events],
            )

    def analysis_notifications(self, dataset, provenance, after, limit):
        with self.connect() as db:
            rows = db.execute(
                """SELECT id, event FROM analysis_notifications
                   WHERE dataset_id = ? AND provenance = ? AND id > ? ORDER BY id LIMIT ?""",
                (dataset, provenance, after, limit),
            ).fetchall()
        return [dict(json.loads(row["event"]), notification_id=row["id"]) for row in rows]

    def analysis_maintenance(self, dataset, provenance):
        with self.connect() as db:
            history = db.execute(
                """SELECT equipment_id, happened_at, json_extract(details, '$.action') AS action
                   FROM maintenance WHERE dataset_id = ? AND json_extract(details, '$.provenance') IN (?, ?)
                   ORDER BY happened_at""",
                (dataset, provenance, "synthetic_ground_truth" if provenance == "synthetic" else provenance),
            ).fetchall()
            planned = db.execute(
                """SELECT equipment_id, planned_at, duration_minutes
                   FROM maintenance_plans WHERE dataset_id = ? AND provenance = ?""",
                (dataset, provenance),
            ).fetchall()
        return history, planned

    def set_maintenance_plan(self, dataset, provenance, asset, at, duration_minutes=60):
        with self.connect() as db:
            db.execute(
                """INSERT INTO maintenance_plans (dataset_id, provenance, equipment_id, planned_at, duration_minutes)
                   VALUES (?, ?, ?, ?, ?)
                   ON CONFLICT(dataset_id, provenance, equipment_id)
                   DO UPDATE SET planned_at = excluded.planned_at, duration_minutes = excluded.duration_minutes""",
                (dataset, provenance, asset, at.astimezone(LOCAL_TZ).isoformat(), duration_minutes),
            )

    def record_completed_maintenance(self, asset, at, action, provenance):
        record = {
            "equipment_id": asset, "performed_at": at.isoformat(), "action": action,
            "provenance": provenance, "record_type": "completed_maintenance",
        }
        with self.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            rows = db.execute("SELECT details FROM maintenance WHERE dataset_id = 'live' AND equipment_id = ?",
                              (asset,)).fetchall()
            for row in rows:
                existing = json.loads(row["details"])
                if existing["performed_at"] != record["performed_at"]:
                    continue
                if (existing["action"] == action and existing["provenance"] == provenance
                        and existing.get("record_type") == record["record_type"]):
                    return existing
                raise ValueError("Another maintenance record already uses this time")
            self._write_records(db, "live", (), (record,))
            db.execute(
                """DELETE FROM maintenance_plans
                   WHERE dataset_id = 'live' AND provenance = ? AND equipment_id = ? AND planned_at <= ?""",
                (provenance, asset, at.replace(microsecond=0).isoformat()),
            )
        return record

    def observation_window(self, dataset, provenance, asset, from_time, to_time):
        with self.connect() as db:
            rows = db.execute(
                """SELECT timestamp, interval_seconds, provenance, context, measurements FROM telemetry
                   WHERE dataset_id = ? AND equipment_id = ? AND provenance = ?
                   AND timestamp >= ? AND timestamp <= ? ORDER BY timestamp""",
                (dataset, asset, provenance, from_time.isoformat(timespec="microseconds"),
                 to_time.isoformat(timespec="microseconds")),
            ).fetchall()
        return [dict(row) | {"context": json.loads(row["context"]), "measurements": json.loads(row["measurements"])}
                for row in rows]

    def work_orders(self, provenance):
        with self.connect() as db:
            return [json.loads(row["details"]) for row in db.execute(
                "SELECT details FROM work_orders WHERE provenance = ? ORDER BY rowid DESC", (provenance,))]

    def save_work_order(self, order, provenance):
        with self.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            old = db.execute("SELECT details FROM work_orders WHERE id = ?", (order["id"],)).fetchone()
            if old and json.loads(old["details"])["status"] == "completed":
                raise ValueError("This work order is already completed")
            if order["status"] == "completed":
                record={"equipment_id":order["equipment_id"],"performed_at":order["completed_at"],
                        "action":order["completion_action"],"provenance":provenance,
                        "record_type":"completed_maintenance","work_order_id":order["id"]}
                self._write_records(db,"live",(),(record,))
            db.execute("""INSERT INTO work_orders VALUES (?, ?, ?)
                          ON CONFLICT(id) DO UPDATE SET details = excluded.details""",
                       (order["id"], provenance, encode(order)))
