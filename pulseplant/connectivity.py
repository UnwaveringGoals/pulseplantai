"""Transport metadata and freshness are independent of equipment diagnosis."""

from datetime import datetime
from ipaddress import ip_address
import secrets

from fastapi import HTTPException, Request

from .catalog import EQUIPMENT
from .simulator import LOCAL_TZ
from .diagnostics import reporting_interval
from .learning import Sample


def local_client(host):
    try:
        return ip_address(host).is_loopback
    except ValueError:
        return False


def require_ingestion_access(request: Request, token: str | None):
    if token:
        expected = "Bearer " + token
        supplied = request.headers.get("authorization", "")
        if not secrets.compare_digest(supplied.encode(), expected.encode()):
            raise HTTPException(401, "A valid ingestion credential is required", headers={"WWW-Authenticate": "Bearer"})
    elif not local_client(request.client.host if request.client else ""):
        raise HTTPException(503, "Remote ingestion requires a configured server credential")


def receipt_metadata(request: Request):
    label = request.headers.get("x-pulseplant-simulation", "")
    network = request.headers.get("x-pulseplant-network", "unknown")
    if len(label) > 64 or any(not (char.isalnum() or char in "_-") for char in label):
        raise HTTPException(422, "Simulation label must be a short identifier")
    if network not in {"unknown", "5g_hotspot", "4g_hotspot", "wifi", "ethernet"}:
        raise HTTPException(422, "Unsupported reported network type")
    return {
        "synthetic_reported": bool(label), "simulation_label": label or None,
        "network_type_reported": network, "network_type_verified": None,
        "network_verification": "unverified", "transport": "HTTP ingestion",
    }


def connectivity_status(store, provenance, now):
    rows = store.analysis_observations("live", provenance, at=now, limit=7)
    receipts = {}
    for row in store.receipts():
        old = receipts.get(row["equipment_id"])
        if old is None or row["received_at"] > old["received_at"]:
            receipts[row["equipment_id"]] = row
    equipment = []
    for asset in EQUIPMENT:
        stream = rows[asset]
        latest = stream[-1] if stream else None
        observed = datetime.fromisoformat(latest["timestamp"]) if latest else None
        samples = [Sample(datetime.fromisoformat(row["timestamp"]), row["interval_seconds"],
                          row["context"], row["measurements"], {}) for row in stream]
        cadence = reporting_interval(samples) if samples else None
        stale = observed is None or (now-observed).total_seconds() > 3*cadence
        receipt = receipts.get(asset) if provenance == "reported_unverified" else None
        equipment.append({
            "equipment_id": asset, "status": "stale" if stale and latest else "live" if latest else "no_data",
            "last_measurement_at": observed.isoformat() if observed else None,
            "last_received_at": receipt["received_at"] if receipt else None,
            "expected_interval_seconds": cadence,
            "transport_metadata": receipt["metadata"] if receipt else None,
        })
    received = [item["last_received_at"] for item in equipment if item["last_received_at"]]
    return {
        "as_of": now.isoformat(), "source": provenance,
        "status": "live" if all(item["status"] == "live" for item in equipment) else
                  "no_data" if all(item["status"] == "no_data" for item in equipment) else "partial_or_stale",
        "last_received_at": max(received) if received else None,
        "network_type_verified": None, "network_status": "5G-ready · transmission network unverified",
        "equipment": equipment,
    }
