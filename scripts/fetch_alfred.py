"""Append completed months of point-in-time inputs for the dashboard history."""
from calendar import monthrange
from collections import deque
from concurrent.futures import ThreadPoolExecutor
import csv
from datetime import date, datetime, timedelta, timezone
import json
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import urlopen


ALFRED_URL = "https://alfred.stlouisfed.org/graph/alfredgraph.csv"
HISTORY_PATH = Path(__file__).resolve().parent.parent / "data" / "alfred-history.json"
FIRST_YEAR = 2006
CURVE_VINTAGE_START = "2014-01-27"
# Each series needs only enough observations to compute its latest signal.
# The earliest available vintage differs by series.
ARCHIVED_SERIES = {
    "T10Y3M": (CURVE_VINTAGE_START, 1),
    "T10Y2Y": (CURVE_VINTAGE_START, 1),
    "DGS10": ("2005-06-28", 10),
    "DGS3MO": ("2005-06-28", 10),
    "DGS2": ("2005-06-28", 10),
    "UNRATE": ("1960-03-15", 15),
    "CFNAIMA3": ("2011-05-23", 1),
    "PERMIT": ("1999-08-17", 15),
    "ICSA": ("2009-05-28", 4),
    "BAMLH0A0HYM2": ("2023-11-28", 1),
    "GDPC1": ("1991-12-04", 2),
    "UMCSENT": ("1998-07-31", 1),
}
YIELD_COMPONENTS = {"DGS10", "DGS3MO", "DGS2"}
BATCH_SIZE = 12  # Maximum number of series lines in one ALFRED graph export.


def fetch_vintages(series_id: str, vintages: list[str], limit: int) -> dict:
    earliest = f"{int(vintages[0][:4]) - 2}-01-01"
    params = {
        "id": ",".join([series_id] * len(vintages)),
        "vintage_date": ",".join(vintages),
        "cosd": ",".join([earliest] * len(vintages)),
    }
    with urlopen(f"{ALFRED_URL}?{urlencode(params)}", timeout=45) as response:
        rows = csv.reader(response.read().decode("utf-8-sig").splitlines())

    columns = [f"{series_id}_{vintage.replace('-', '')}" for vintage in vintages]
    if next(rows, []) != ["observation_date", *columns]:
        raise RuntimeError(f"Unexpected ALFRED CSV header for {series_id} at {vintages[0]}")

    points = [deque(maxlen=limit) for _ in vintages]
    for obs_date, *values in rows:
        for value, vintage, series in zip(values, vintages, points, strict=True):
            if value not in ("", ".") and obs_date <= vintage:
                series.append({"d": obs_date, "v": float(value)})

    return {vintage: list(series) for vintage, series in zip(vintages, points, strict=True) if series}


def restore_early_spreads(series: dict) -> None:
    long_yield = {p["d"]: p["v"] for p in series.get("DGS10", [])}
    for spread, short_yield in (("T10Y3M", "DGS3MO"), ("T10Y2Y", "DGS2")):
        matching = [
            {"d": p["d"], "v": round(long_yield[p["d"]] - p["v"], 2)}
            for p in series.get(short_yield, []) if p["d"] in long_yield
        ]
        if matching:
            series[spread] = matching[-1:]
    for series_id in YIELD_COMPONENTS:
        series.pop(series_id, None)


def last_completed_month() -> date:
    return datetime.now(timezone.utc).date().replace(day=1) - timedelta(days=1)


def write_history(months: dict) -> None:
    # Keep completed months on individual lines so subsequent refreshes are easy to review.
    lines = [
        f'  "{vintage}":{json.dumps(series, separators=(",", ":"), allow_nan=False)}'
        for vintage, series in sorted(months.items())
    ]
    HISTORY_PATH.parent.mkdir(parents=True, exist_ok=True)
    staging = HISTORY_PATH.with_suffix(".tmp")
    staging.write_text('{"months":{\n' + ",\n".join(lines) + "\n}}\n", encoding="utf-8")
    staging.replace(HISTORY_PATH)


def main() -> None:
    latest = last_completed_month()
    months = json.loads(HISTORY_PATH.read_text(encoding="utf-8"))["months"] if HISTORY_PATH.exists() else {}
    missing = [
        month_end.isoformat()
        for year in range(FIRST_YEAR, latest.year + 1)
        for month in range(1, 13)
        if (month_end := date(year, month, monthrange(year, month)[1])) <= latest
        and month_end.isoformat() not in months
    ]
    if not missing:
        print("ALFRED history is current.")
        return

    batches = []
    for series_id, (first_vintage, limit) in ARCHIVED_SERIES.items():
        vintages = [
            vintage for vintage in missing if vintage >= first_vintage
            and (series_id not in YIELD_COMPONENTS or vintage < CURVE_VINTAGE_START)
        ]
        batches.extend((series_id, vintages[i:i + BATCH_SIZE], limit) for i in range(0, len(vintages), BATCH_SIZE))

    pending = {vintage: {} for vintage in missing}
    with ThreadPoolExecutor(max_workers=6) as pool:
        downloads = [(series_id, pool.submit(fetch_vintages, series_id, vintages, limit))
                     for series_id, vintages, limit in batches]
        for series_id, download in downloads:
            for vintage, points in download.result().items():
                pending[vintage][series_id] = points

    for vintage, series in pending.items():
        if vintage < CURVE_VINTAGE_START:
            restore_early_spreads(series)
        required = {"T10Y3M", "T10Y2Y"} | {
            series_id for series_id, (first_vintage, _) in ARCHIVED_SERIES.items()
            if vintage >= first_vintage and series_id not in YIELD_COMPONENTS
        }
        if not required.issubset(series):
            raise RuntimeError(f"Missing ALFRED inputs for {vintage}: {sorted(required.difference(series))}")

    write_history(months | pending)
    print(f"Added {len(missing)} months of ALFRED history through {missing[-1]}.")


if __name__ == "__main__":
    main()
