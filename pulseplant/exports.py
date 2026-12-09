"""Operational export serialization with explicit units, scope and provenance."""

import csv
import io
import json
from datetime import datetime

from fastapi.responses import Response

from .catalog import SIGNALS

EXPORT_KINDS = ("telemetry", "ai_findings", "incident_timelines", "predictions",
                "maintenance_recommendations", "schedules", "work_orders", "recovery", "sustainability")


def sanitize(value, secret):
    if isinstance(value, dict):
        return {key: sanitize(item, secret) for key, item in value.items()
                if not any(word in key.lower() for word in ("credential", "authorization", "password", "secret", "token"))}
    if isinstance(value, list):
        return [sanitize(item, secret) for item in value]
    if isinstance(value, str) and secret:
        return value.replace(secret, "[REDACTED]")
    return value


def leaves(value, prefix=""):
    if isinstance(value, dict):
        if not value:
            yield prefix, "{}"
        for key, item in value.items():
            yield from leaves(item, prefix+"."+key if prefix else key)
    elif isinstance(value, list):
        if not value:
            yield prefix, "[]"
        for index, item in enumerate(value):
            yield from leaves(item, f"{prefix}[{index}]")
    else:
        yield prefix, value


def csv_value(value):
    # Prevent spreadsheet programs interpreting user-supplied text as formulas.
    if isinstance(value, str) and value.lstrip().startswith(("=", "+", "-", "@", "\t", "\r")):
        return "'"+value
    return value


def export_response(metadata, sections, format, secret=None):
    payload = sanitize({"metadata": metadata, "units_by_equipment": SIGNALS, "data": sections}, secret)
    headers = {"Content-Disposition": f'attachment; filename="pulseplant-{metadata["export_kind"]}.{format}"',
               "Cache-Control": "no-store"}
    if format == "json":
        return Response(json.dumps(payload, ensure_ascii=False, allow_nan=False, indent=2),
                        media_type="application/json", headers=headers)
    output = io.StringIO(newline="")
    writer = csv.writer(output)
    writer.writerow(("section", "record_index", "equipment_id", "timestamp", "path", "value",
                     "unit", "source", "simulation_label", "exported_at"))
    units = [{"equipment_id": asset, "signal_id": signal, "unit": unit}
             for asset, signals in SIGNALS.items() for signal, unit in signals.items()]
    for section, records in {"metadata": [payload["metadata"]], "signal_units": units, **payload["data"]}.items():
        for index, record in enumerate(records):
            asset = record.get("equipment_id", "")
            timestamp = next((record.get(key) for key in ("timestamp", "as_of", "performed_at", "created_at",
                                                         "planned_at", "last_observed_at") if record.get(key)), "")
            for path, value in leaves(record):
                signal = path.removeprefix("measurements.")
                unit = SIGNALS.get(asset, {}).get(signal, "")
                writer.writerow(tuple(csv_value(item) for item in (
                    section, index, asset, timestamp, path, value, unit, metadata["source"],
                    metadata["simulation_label"] or "", metadata["exported_at"],
                )))
    return Response("\ufeff"+output.getvalue(), media_type="text/csv; charset=utf-8", headers=headers)
