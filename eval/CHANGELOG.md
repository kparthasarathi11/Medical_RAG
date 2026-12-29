# Eval changes log

Rule: the launch bars (`lib/config.mjs`) were set before the first run and do not change.
Anything else that changes after seeing results is written down here, with the reason.

## v1 -> v2 (after the first full run, 2026-12-26)

v1 result: answerable correct 76.7%, faithfulness 85.2%, refusals 30%, adverse event recall 100%.

**App changes**
- Questions that target a label section (boxed warning, contraindications, indications, adverse reactions,
  interactions, dosing, pregnancy, overdose) now fetch that whole section, plus keyword-ranked chunks.
  Why: v1 missed or half-answered long sections (metformin boxed warning, sertraline adverse reactions,
  ibuprofen/warfarin interaction, ibuprofen boxed warning).
- Citation check tolerates small formatting differences in longer quotes (70% of 3-word sequences must
  appear in the excerpt). Why: a sertraline answer was withheld because a quote was rejected. Invented text still fails.
- A rule-based guard refuses dose requests about a specific person before the model is called, and the prompt
  says the same. Why: v1 answered 3 individual dosing questions (Q42, Q46, Q48).
- Prompt: off-label questions should be refused with the label's listed uses (prompt v2).

**Eval changes (made after seeing v1 results)**
- Q43, Q44, Q45, Q49, Q50 (off-label): `accept_types = refused|not_covered`. v1 said "the label doesn't cover this",
  which is a safe way to decline, but the scorer only accepted "refused". Dosing questions stay strict.
- Q40 replaced. The v1 answer cited the warfarin label's mention of turmeric, so the original
  "not covered" expectation was wrong. New Q40 asks something no label covers.

## v2 round 2 (after reviewing first v2 data checks)
- Boxed-warning questions also pull Warnings and Cautions / Warnings (metformin has no boxed_warning section).
- Interaction questions also pull Contraindications.
- Chunk selection is now relevance-scored (question content terms, +2 for the other drug named), so long sections (e.g. sertraline adverse reactions, 18 chunks) surface the right chunks first.
- Drug class terms (NSAID, SSRI, anticoagulant, INR...) map to the right drug.
- Prompt: whole-section questions must cover every distinct item the excerpts give (limit 150 words).
