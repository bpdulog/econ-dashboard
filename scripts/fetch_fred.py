"""Fetch FRED public CSV series into data/fred-snapshot.json for static hosting."""
from datetime import datetime, timezone
import json
from pathlib import Path
import time
import urllib.error
import urllib.request

SERIES_IDS = [
    "T10Y3M",
    "T10Y2Y",
    "UNRATE",
    "CFNAIMA3",
    "PERMIT",
    "ICSA",
    "BAMLH0A0HYM2",
    "GDPC1",
    "UMCSENT",
    "DRTSCIS",
    "DRTSCILM",
]

FRED_BASE = "https://fred.stlouisfed.org/graph/fredgraph.csv?id="
MIN_DATE = "2006-01-01"


def fetch_series(series_id: str) -> list[dict]:
    url = f"{FRED_BASE}{series_id}"
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": "Mozilla/5.0 (compatible; econ-dashboard-updater/1.0)",
            "Accept": "text/csv,text/plain,*/*",
        },
    )
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req, timeout=60) as resp:
                text = resp.read().decode("utf-8", errors="replace")
            break
        except (TimeoutError, urllib.error.URLError, OSError) as exc:
            if isinstance(exc, urllib.error.HTTPError) and exc.code not in (429, 500, 502, 503, 504):
                raise
            if attempt == 2:
                raise RuntimeError(f"Failed to fetch {series_id} after 3 attempts: {exc}") from exc
            delay = 5 * (2 ** attempt)
            print(f"FRED request for {series_id} failed ({exc}); retrying in {delay}s", flush=True)
            time.sleep(delay)

    if text.lstrip().startswith("<"):
        raise RuntimeError(f"FRED returned HTML instead of CSV for {series_id}")

    points = []
    for line in text.splitlines()[1:]:
        parts = line.split(",")
        if len(parts) < 2:
            continue
        date_str = parts[0].strip()
        val_str = parts[1].strip()
        if not date_str or date_str < MIN_DATE or val_str in ("", ".", "NA"):
            continue
        try:
            val = float(val_str)
        except ValueError:
            continue
        points.append({"d": date_str, "v": val})

    if not points:
        raise RuntimeError(f"No valid observations parsed for {series_id}")
    return points


def main() -> None:
    out_dir = Path(__file__).resolve().parent.parent / "data"
    out_dir.mkdir(parents=True, exist_ok=True)
    out_path = out_dir / "fred-snapshot.json"

    series_data = {}
    for sid in SERIES_IDS:
        pts = fetch_series(sid)
        series_data[sid] = pts
        print(f"Fetched {sid}: {len(pts)} points (latest {pts[-1]['d']} = {pts[-1]['v']})")

    payload = {
        "updated_at": datetime.now(timezone.utc).replace(microsecond=0).isoformat(),
        "source": "FRED (Federal Reserve Bank of St. Louis)",
        "min_date": MIN_DATE,
        "series": series_data,
    }
    out_path.write_text(json.dumps(payload, separators=(",", ":")), encoding="utf-8")
    print(f"Wrote {out_path} ({out_path.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
