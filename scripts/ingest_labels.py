#!/usr/bin/env python3
"""Chunk the labels in data/labels/ by section and load them into Supabase `label_chunks`.

  python3 scripts/ingest_labels.py --dry-run     # show what would be loaded, no network
  python3 scripts/ingest_labels.py               # load (needs SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY)

Re-running replaces each drug's rows, so it is safe to repeat.
"""
import argparse
import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from labels_common import DRUGS, label_to_chunks, load_label_file  # noqa: E402

LABEL_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data", "labels")
BATCH = 100


def rest(base, key, method, path, body=None, prefer=None):
    headers = {"apikey": key, "Content-Type": "application/json"}
    if not key.startswith("sb_"):  # legacy service_role keys are JWTs; new sb_secret_ keys go in apikey only
        headers["Authorization"] = f"Bearer {key}"
    if prefer:
        headers["Prefer"] = prefer
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(f"{base}/rest/v1{path}", data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=60) as resp:
            return resp.read()
    except urllib.error.HTTPError as e:
        raise SystemExit(f"Supabase {method} {path} failed: {e.code} {e.read().decode()[:300]}")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()

    base = key = None
    if not args.dry_run:
        base = (os.environ.get("SUPABASE_URL") or "").rstrip("/")
        key = os.environ.get("SUPABASE_SERVICE_ROLE_KEY") or ""
        if not base or not key:
            raise SystemExit("Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY first (or use --dry-run).")

    total = 0
    missing = []
    for slug, (display, term) in DRUGS.items():
        path = os.path.join(LABEL_DIR, f"{slug}.json")
        if not os.path.exists(path):
            missing.append(slug)
            continue
        label = load_label_file(path, term)
        rows = label_to_chunks(label, display)
        sections = sorted({r["section_title"] for r in rows})
        print(f"{display:<14} set_id={rows[0]['set_id']}  chunks={len(rows):<4} sections={len(sections)}")
        if args.dry_run:
            print("               " + ", ".join(sections))
        else:
            rest(base, key, "DELETE", f"/label_chunks?drug_name=eq.{urllib.parse.quote(display)}")
            for i in range(0, len(rows), BATCH):
                rest(base, key, "POST", "/label_chunks", rows[i:i + BATCH], prefer="return=minimal")
        total += len(rows)

    print(f"\n{'Would load' if args.dry_run else 'Loaded'} {total} chunks.")
    if missing:
        print(f"Missing label files for: {', '.join(missing)} (run scripts/download_labels.py)")
        sys.exit(1)


if __name__ == "__main__":
    main()
