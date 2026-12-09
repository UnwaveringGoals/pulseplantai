"""Retain actual observations and explicit gaps across sampling-rate changes."""

from datetime import datetime, timedelta


def chart_observations(rows, signal, bucket_seconds):
    buckets = {}
    gaps = []
    previous = None
    for row in rows:
        stamp = datetime.fromisoformat(row["timestamp"])
        if previous is not None:
            before = datetime.fromisoformat(previous["timestamp"])
            cadence = max(previous["interval_seconds"], row["interval_seconds"])
            if (stamp-before).total_seconds() > 3*cadence:
                gaps.append({
                    "start_at": (before+timedelta(seconds=previous["interval_seconds"])).isoformat(),
                    "resumed_at": row["timestamp"],
                    "duration_seconds": (stamp-before).total_seconds(),
                })
        buckets.setdefault(int(stamp.timestamp())//bucket_seconds, []).append(row)
        previous = row
    selected = {}
    for group in buckets.values():
        candidates = [group[0], group[-1]]
        numeric = [row for row in group if isinstance(row["measurements"].get(signal), (int, float))]
        if numeric:
            candidates.extend((min(numeric, key=lambda row: row["measurements"][signal]),
                               max(numeric, key=lambda row: row["measurements"][signal])))
        # Preserve missing-signal boundaries so downsampling cannot silently join them.
        for index, row in enumerate(group):
            if row["measurements"].get(signal) is None and (
                index == 0 or index == len(group)-1 or group[index-1]["measurements"].get(signal) is not None
            ):
                candidates.append(row)
        for row in candidates:
            selected[row["timestamp"]] = row
    # Preserve the exact observations on either side of real telemetry gaps.
    for index, row in enumerate(rows[1:], start=1):
        if any(gap["resumed_at"] == row["timestamp"] for gap in gaps):
            selected[rows[index-1]["timestamp"]] = rows[index-1]
            selected[row["timestamp"]] = row
    return sorted(selected.values(), key=lambda row: datetime.fromisoformat(row["timestamp"])), gaps
