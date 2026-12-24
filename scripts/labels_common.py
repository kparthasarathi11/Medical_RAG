"""Shared helpers for downloading and chunking openFDA drug labels (standard library only)."""
import json
import re

# slug -> (display name used in the database and app, openFDA generic_name search term)
DRUGS = {
    "metformin": ("Metformin", "metformin"),
    "atorvastatin": ("Atorvastatin", "atorvastatin"),
    "amlodipine": ("Amlodipine", "amlodipine"),
    "lisinopril": ("Lisinopril", "lisinopril"),
    "levothyroxine": ("Levothyroxine", "levothyroxine"),
    "omeprazole": ("Omeprazole", "omeprazole"),
    "sertraline": ("Sertraline", "sertraline"),
    "amoxicillin": ("Amoxicillin", "amoxicillin"),
    "ibuprofen": ("Ibuprofen", "ibuprofen"),
    "warfarin": ("Warfarin", "warfarin"),
}

# openFDA field -> section title shown in citations. Order = order stored.
SECTIONS = [
    ("boxed_warning", "Boxed Warning"),
    ("indications_and_usage", "Indications and Usage"),
    ("dosage_and_administration", "Dosage and Administration"),
    ("dosage_forms_and_strengths", "Dosage Forms and Strengths"),
    ("contraindications", "Contraindications"),
    ("warnings_and_cautions", "Warnings and Precautions"),
    ("warnings", "Warnings"),
    ("precautions", "Precautions"),
    ("adverse_reactions", "Adverse Reactions"),
    ("drug_interactions", "Drug Interactions"),
    ("use_in_specific_populations", "Use in Specific Populations"),
    ("pregnancy", "Pregnancy"),
    ("nursing_mothers", "Nursing Mothers"),
    ("lactation", "Lactation"),
    ("pediatric_use", "Pediatric Use"),
    ("geriatric_use", "Geriatric Use"),
    ("overdosage", "Overdosage"),
    ("description", "Description"),
    ("clinical_pharmacology", "Clinical Pharmacology"),
    ("mechanism_of_action", "Mechanism of Action"),
]

# A label needs these to be useful. warnings OR warnings_and_cautions counts once.
CORE = [
    ("indications_and_usage",),
    ("dosage_and_administration",),
    ("contraindications",),
    ("adverse_reactions",),
    ("drug_interactions",),
    ("warnings_and_cautions", "warnings"),
]

CHUNK_CHARS = 1200


def _pieces(label, key):
    val = label.get(key)
    if isinstance(val, str):
        val = [val]
    if not isinstance(val, list):
        return []
    out = []
    for p in val:
        if isinstance(p, str):
            p = re.sub(r"\s+", " ", p).strip()
            if p:
                out.append(p)
    return out


def section_text(label, key):
    return "\n\n".join(_pieces(label, key))


def total_chars(label):
    return sum(len(section_text(label, k)) for k, _ in SECTIONS)


def core_count(label):
    return sum(1 for group in CORE if any(_pieces(label, k) for k in group))


def is_single_ingredient(label, term):
    """True if the label is for `term` alone (not a combination product)."""
    names = (label.get("openfda") or {}).get("generic_name") or []
    if not names:
        return False
    if len({n.strip().lower() for n in names}) != 1:
        return False
    name = names[0].lower()
    if re.search(r"\band\b|,|/|\+", name):
        return False
    return term.lower() in name


def is_prescription(label):
    types = (label.get("openfda") or {}).get("product_type") or []
    return any("PRESCRIPTION" in t.upper() for t in types)


def pick_label(results, term):
    """Choose the best single-ingredient prescription label from a list of openFDA results."""
    candidates = [
        r for r in results
        if is_single_ingredient(r, term) and is_prescription(r) and core_count(r) >= 4
    ]
    if not candidates:
        return None
    candidates.sort(key=lambda r: (core_count(r), total_chars(r), r.get("effective_time", "")), reverse=True)
    return candidates[0]


def _split_long(piece, max_chars):
    """Split one long piece at sentence ends, then at spaces if a sentence is still too long."""
    sentences = re.split(r"(?<=[.;:])\s+", piece)
    out = []
    for s in sentences:
        while len(s) > max_chars:
            cut = s.rfind(" ", 0, max_chars)
            cut = cut if cut > max_chars // 2 else max_chars
            out.append(s[:cut].strip())
            s = s[cut:].strip()
        if s:
            out.append(s)
    return out


def chunk_pieces(pieces, max_chars=CHUNK_CHARS):
    units = []
    for p in pieces:
        units.extend([p] if len(p) <= max_chars else _split_long(p, max_chars))
    chunks, cur = [], ""
    for u in units:
        if cur and len(cur) + 2 + len(u) > max_chars:
            chunks.append(cur)
            cur = u
        else:
            cur = f"{cur}\n\n{u}" if cur else u
    if cur:
        chunks.append(cur)
    return chunks


def label_to_chunks(label, display_name):
    set_id = label.get("set_id") or (label.get("openfda") or {}).get("spl_set_id", [""])[0]
    if not set_id:
        raise ValueError(f"{display_name}: label has no set_id")
    rows = []
    for key, title in SECTIONS:
        pieces = _pieces(label, key)
        for i, text in enumerate(chunk_pieces(pieces)):
            rows.append({
                "drug_name": display_name,
                "set_id": set_id,
                "section_code": key,
                "section_title": title,
                "chunk_index": i,
                "chunk_text": text,
                "effective_time": label.get("effective_time"),
            })
    return rows


def load_label_file(path, term):
    """Accepts our wrapper {"label": {...}}, a raw openFDA response {"results": [...]}, or a bare label."""
    with open(path, encoding="utf-8") as f:
        data = json.load(f)
    if isinstance(data, dict) and "label" in data:
        return data["label"]
    if isinstance(data, dict) and "results" in data:
        label = pick_label(data["results"], term)
        if label is None:
            raise ValueError(
                f"{path}: no single-ingredient prescription label with the core sections found. "
                "Re-download with limit=25 (see README) or run scripts/download_labels.py."
            )
        return label
    if isinstance(data, dict) and "set_id" in data:
        return data
    raise ValueError(f"{path}: unrecognised label file format")
