#!/usr/bin/env python3
"""Offline self-test for label picking and chunking:  python3 scripts/check_labels.py"""
import json
import os
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import labels_common as lc  # noqa: E402


def make_label(name="METFORMIN HYDROCHLORIDE", rx=True, core=True, set_id="abc-123", extra_len=50, names=None):
    label = {
        "set_id": set_id,
        "effective_time": "20240101",
        "openfda": {
            "generic_name": names or [name],
            "product_type": ["HUMAN PRESCRIPTION DRUG" if rx else "HUMAN OTC DRUG"],
            "manufacturer_name": ["Acme"],
        },
        "boxed_warning": ["WARNING: LACTIC ACIDOSIS. Postmarketing cases have occurred."],
    }
    if core:
        label.update({
            "indications_and_usage": ["Indicated as an adjunct to diet and exercise."],
            "dosage_and_administration": ["Start at 500 mg twice daily. " * extra_len],
            "contraindications": ["Severe renal impairment (eGFR below 30). Metabolic acidosis."],
            "warnings_and_cautions": ["Lactic acidosis. Vitamin B12 deficiency."],
            "adverse_reactions": ["Diarrhea, nausea, vomiting, flatulence."],
            "drug_interactions": ["Carbonic anhydrase inhibitors may increase the risk of lactic acidosis."],
        })
    return label


class Tests(unittest.TestCase):
    def test_picks_single_ingredient_rx_with_core_sections(self):
        good = make_label(set_id="good", extra_len=10)
        better = make_label(set_id="better", extra_len=80)
        otc = make_label(set_id="otc", rx=False, extra_len=500)
        combo = make_label(set_id="combo", names=["METFORMIN HYDROCHLORIDE", "SITAGLIPTIN"], extra_len=500)
        combo2 = make_label(set_id="combo2", name="metformin and glipizide", extra_len=500)
        thin = make_label(set_id="thin", core=False)
        picked = lc.pick_label([otc, combo, combo2, thin, good, better], "metformin")
        self.assertEqual(picked["set_id"], "better")

    def test_none_when_nothing_suitable(self):
        self.assertIsNone(lc.pick_label([make_label(rx=False), make_label(core=False)], "metformin"))
        self.assertIsNone(lc.pick_label([make_label()], "warfarin"))

    def test_chunks_keep_section_and_respect_size(self):
        rows = lc.label_to_chunks(make_label(extra_len=200), "Metformin")
        titles = {r["section_title"] for r in rows}
        self.assertIn("Contraindications", titles)
        self.assertIn("Boxed Warning", titles)
        self.assertTrue(all(len(r["chunk_text"]) <= lc.CHUNK_CHARS for r in rows))
        dosing = [r for r in rows if r["section_code"] == "dosage_and_administration"]
        self.assertGreater(len(dosing), 1)
        self.assertEqual([r["chunk_index"] for r in dosing], list(range(len(dosing))))
        self.assertTrue(all(r["set_id"] == "abc-123" and r["drug_name"] == "Metformin" for r in rows))

    def test_one_giant_unbroken_piece_is_still_split(self):
        text = "x" * 5000
        chunks = lc.chunk_pieces([text])
        self.assertTrue(all(len(c) <= lc.CHUNK_CHARS for c in chunks))
        self.assertEqual("".join(chunks), text)

    def test_missing_set_id_is_an_error(self):
        label = make_label()
        del label["set_id"]
        with self.assertRaises(ValueError):
            lc.label_to_chunks(label, "Metformin")

    def test_load_accepts_wrapper_raw_response_and_bare_label(self):
        label = make_label(set_id="w1")
        with tempfile.TemporaryDirectory() as d:
            for name, payload in {
                "wrapper": {"drug": "Metformin", "label": label},
                "raw": {"meta": {}, "results": [make_label(rx=False), label]},
                "bare": label,
            }.items():
                p = os.path.join(d, f"{name}.json")
                with open(p, "w") as f:
                    json.dump(payload, f)
                self.assertEqual(lc.load_label_file(p, "metformin")["set_id"], "w1")
            p = os.path.join(d, "bad.json")
            with open(p, "w") as f:
                json.dump({"results": [make_label(rx=False)]}, f)
            with self.assertRaises(ValueError):
                lc.load_label_file(p, "metformin")


if __name__ == "__main__":
    unittest.main(verbosity=2)
