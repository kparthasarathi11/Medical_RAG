#!/usr/bin/env python3
"""Download one FDA prescription label per drug from openFDA into data/labels/<drug>.json.

Run on your own computer (needs internet):   python3 scripts/download_labels.py
Optional: set OPENFDA_API_KEY for a higher rate limit (not required for 10 drugs).

Each saved file is {"drug", "fetched_at", "source_url", "label": {...}} where `label` is the
openFDA record chosen as the best single-ingredient prescription label for that drug.
"""
import datetime
import json
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from labels_common import DRUGS, SECTIONS, pick_label, total_chars  # noqa: E402

API = "https://api.fda.gov/drug/label.json"
OUT_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data", "labels")


def build_url(term, limit=25):
    search = f'openfda.generic_name:"{term}"+AND+openfda.product_type:"HUMAN+PRESCRIPTION+DRUG"'
    params = f"search={urllib.parse.quote(search, safe=':+')}&limit={limit}"
    key = os.environ.get("OPENFDA_API_KEY")
    if key:
        params += f"&api_key={urllib.parse.quote(key)}"
    return f"{API}?{params}"


def fetch_json(url, retries=3):
    for attempt in range(retries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "medinfo-assistant/0.1"})
            with urllib.request.urlopen(req, timeout=60) as resp:
                return json.load(resp)
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return {"results": []}  # openFDA uses 404 for "no matches"
            if e.code in (429, 500, 502, 503, 504) and attempt < retries - 1:
                time.sleep(2 ** (attempt + 1))
                continue
            raise
        except urllib.error.URLError:
            if attempt < retries - 1:
                time.sleep(2 ** (attempt + 1))
                continue
            raise


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    failures = []
    print(f"{'drug':<15}{'set_id':<40}{'effective':<11}{'sections':<10}{'chars':<8}manufacturer")
    for slug, (display, term) in DRUGS.items():
        url = build_url(term)
        try:
            data = fetch_json(url)
        except Exception as e:  # noqa: BLE001
            failures.append((slug, f"request failed: {e}"))
            continue
        label = pick_label(data.get("results", []), term)
        if label is None:
            failures.append((slug, "no suitable single-ingredient prescription label in results"))
            continue
        out = {
            "drug": display,
            "fetched_at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
            "source_url": url,
            "label": label,
        }
        with open(os.path.join(OUT_DIR, f"{slug}.json"), "w", encoding="utf-8") as f:
            json.dump(out, f, ensure_ascii=False, indent=1)
        n_sections = sum(1 for k, _ in SECTIONS if label.get(k))
        maker = ((label.get("openfda") or {}).get("manufacturer_name") or ["?"])[0]
        print(f"{slug:<15}{label.get('set_id', '?'):<40}{label.get('effective_time', '?'):<11}{n_sections:<10}{total_chars(label):<8}{maker}")
        time.sleep(0.5)

    if failures:
        print("\nFAILED:")
        for slug, why in failures:
            print(f"  {slug}: {why}")
        print("\nFor a failed drug, open this in your browser, save the page as data/labels/<drug>.json,")
        print("and the ingest script will pick the best label from it:")
        print(f"  {API}?search=openfda.generic_name:%22<drug>%22&limit=25")
        sys.exit(1)
    print(f"\nSaved {len(DRUGS)} labels to data/labels/. Next: python3 scripts/ingest_labels.py --dry-run")


if __name__ == "__main__":
    main()
