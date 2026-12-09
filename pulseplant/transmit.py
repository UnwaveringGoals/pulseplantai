"""Send the shared synthetic simulator's frames over the machine's active network."""

import argparse
import json
import os
import sys
import time
from datetime import datetime
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

from .catalog import Baselines
from .simulator import LOCAL_TZ, SCENARIOS, demo_conditions, generate


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def endpoint(backend_url):
    from ipaddress import ip_address

    parsed = urlsplit(backend_url)
    try:
        loopback = parsed.hostname == "localhost" or ip_address(parsed.hostname or "").is_loopback
    except ValueError:
        loopback = False
    if (not parsed.hostname or parsed.username or parsed.password or parsed.query or parsed.fragment
            or (parsed.scheme != "https" and not (parsed.scheme == "http" and loopback))):
        raise ValueError("Use an HTTPS backend URL without credentials, query strings or fragments. Local loopback HTTP is supported.")
    return backend_url.rstrip("/") + "/api/v1/telemetry"


def packet_batch(timestamp, interval, seed, baseline, scenario, step):
    frame = generate(timestamp, interval, seed, baseline, demo_conditions(scenario, step))
    return [{"equipment_id": asset, "timestamp": frame.timestamp.isoformat(),
             "interval_seconds": frame.interval_seconds, "context": frame.context,
             "measurements": measurements} for asset, measurements in frame.equipment.items()]


def transmit(url, token, packets, scenario, network, timeout=10):
    request = Request(url, data=json.dumps(packets, allow_nan=False).encode(), method="POST", headers={
        "Content-Type": "application/json", "Authorization": "Bearer " + token,
        "X-PulsePlant-Simulation": scenario, "X-PulsePlant-Network": network,
    })
    started = time.perf_counter()
    with build_opener(NoRedirect()).open(request, timeout=timeout) as response:
        result = json.load(response)
    return result, round((time.perf_counter()-started)*1000, 1)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--backend-url", default=os.getenv("PULSEPLANT_BACKEND_URL", ""))
    parser.add_argument("--interval", type=int, default=15, help="Actual sample interval in seconds")
    parser.add_argument("--count", type=int, default=0, help="Number of batches, or 0 to run continuously")
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--scenario", choices=SCENARIOS, default="healthy")
    parser.add_argument("--start-step", type=int, default=0, help="Starting hour in the existing 72-step scenario")
    parser.add_argument("--step-seconds", type=int, default=60, help="Elapsed real seconds per scenario step")
    parser.add_argument("--network", choices=["unknown", "5g_hotspot", "4g_hotspot", "wifi", "ethernet"], default="unknown",
                        help="Operator-reported network type. This does not verify 5G.")
    parser.add_argument("--baselines", type=Path, help="Optional JSON overrides for the shared design baseline")
    args = parser.parse_args(argv)
    token = os.getenv("PULSEPLANT_INGEST_TOKEN", "")
    try:
        url = endpoint(args.backend_url)
        if len(token) < 32 or any(char.isspace() for char in token):
            raise ValueError("Set PULSEPLANT_INGEST_TOKEN to the server's ingestion credential.")
        if not 1 <= args.interval <= 3600 or args.count < 0 or not 0 <= args.start_step <= 71 or args.step_seconds < 1:
            raise ValueError("Use an interval from 1 to 3600, a nonnegative count, a start step from 0 to 71 and positive step seconds.")
        baseline = Baselines(**(json.loads(args.baselines.read_text(encoding="utf-8")) if args.baselines else {}))
    except (ValueError, TypeError, OSError):
        print("Invalid transmitter configuration. Check the URL, environment credential, interval and baseline file.", file=sys.stderr)
        return 2
    print("Synthetic transmission started. Network type is operator-reported and unverified.", flush=True)
    start = time.monotonic()
    count = 0
    try:
        while args.count == 0 or count < args.count:
            batch_start = time.monotonic()
            step = min(71, args.start_step + int((batch_start-start)/args.step_seconds))
            packets = packet_batch(datetime.now(LOCAL_TZ), args.interval, args.seed, baseline, args.scenario, step)
            result, latency = transmit(url, token, packets, args.scenario, args.network)
            count += 1
            print(json.dumps({"sent_at": datetime.now(LOCAL_TZ).isoformat(), "batch": count,
                              "inserted": result["inserted"], "duplicates": result["duplicates"],
                              "request_latency_ms": latency, "synthetic": True, "scenario_step": step,
                              "network_verified": False}), flush=True)
            if args.count == 0 or count < args.count:
                time.sleep(max(0, args.interval-(time.monotonic()-batch_start)))
    except KeyboardInterrupt:
        print("Transmission stopped.", flush=True)
    except HTTPError as exc:
        print(f"Transmission stopped after HTTP {exc.code}. No batch was queued or retried.", file=sys.stderr)
        return 1
    except (URLError, TimeoutError, OSError, ValueError, KeyError):
        print("Transmission stopped after a network or response error. No batch was queued or retried.", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
