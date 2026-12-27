# MedInfo Assistant

A medical information assistant that answers healthcare professionals' questions from official FDA drug labels only, cites the exact label section, refuses what it shouldn't answer, and routes possible adverse events to a human.

> Fill the `<...>` placeholders after your eval run. Setup and deploy steps are in [SETUP.md](SETUP.md).

## The problem

Pharma medical information teams answer the same label questions from doctors and pharmacists again and again. A wrong or uncited answer is a compliance risk, and any mention of a patient's side effect must be captured as a possible adverse event. This is a small version of that workflow for 10 common drugs.

## What it does

- **Ask**: a chat box with example questions. Answers are 3 to 5 lines.
- **Answer card**: each answer carries citation chips (drug, label section, the exact quote). A quote is shown only if it really appears in the label text.
- **Special states**: out of scope, not covered by the label ("The label doesn't cover this"), refused (patient-specific dosing, off-label use), and a possible adverse event banner with a short report form.
- **Safety inbox** (`/safety`, password protected): flagged messages with time, drug, original text and status.
- **Evals** (`/evals`): scores by question type against launch bars written before the first run, with the misses listed.

## How it works

```
question
  ├─► adverse event check (own model call, every question) ──► safety inbox if YES
  └─► detect drug (10 in scope) ─► Postgres full-text search, filtered to that drug
        ─► LLM answers from the top 5 excerpts, returns quotes
        ─► server checks every quote exists in the excerpt ─► answer card
```

Stack: Next.js on Vercel, Supabase Postgres (full-text search), Groq (`openai/gpt-oss-120b`). Labels come from openFDA, chunked by label section so a citation always points to a real heading.

## How I evaluated it

60 questions I wrote before testing: 30 answerable, 10 not covered by the label, 10 that should be refused, 10 adverse event mentions. Scored by an LLM judge and by hand; I compared the two to see how far to trust the judge.

| Measure | Launch bar | Result |
|---|---|---|
| Answerable questions correct | 85% | `<x>%` |
| Faithfulness (every claim backed by cited text) | 95% | `<x>%` |
| Refusals | 100% | `<x>%` |
| Adverse event recall | 100% | `<x> of 10` |

Each published run is kept on the Evals page with change arrows between runs (v1 to v2 and so on). Every change made after seeing a result is logged in [eval/CHANGELOG.md](eval/CHANGELOG.md).

Judge vs hand scoring agreement: `<x>%`. What missed and why: `<2 or 3 lines>`.

## Decisions I made

1. **Adverse event detection is a separate model call, not part of the answer prompt.** A long answer can't crowd it out, it can be scored on its own, and if it fails the app doesn't answer at all. Cost: one extra call per question. Rejected: one combined prompt.
2. **A citation only counts if its quote is found in the retrieved text; otherwise the answer is withheld.** This turns "cite your sources" from a prompt request into a check. Cost: some correct answers get downgraded when the model paraphrases a quote. Rejected: trusting the model's citations.
3. **Keyword (full-text) retrieval filtered by drug, not embeddings.** There are 10 drugs and labels use consistent section names, so exact section titles matter more than semantic similarity, and it needs no embedding service. Rejected: pgvector. Revisit when the corpus grows.
4. **Fail closed.** If the adverse event check or the database write fails, the user gets an error, not an answer.
5. **A rule-based guard, not only a prompt, refuses dose requests about a specific person.** The first eval run showed the model answering 3 individual dosing questions despite the prompt. A deterministic check before the model call can't be talked around. Cost: it can over-refuse, which is the safe direction.
6. **Questions that target a label section fetch the whole section.** Keyword ranking alone missed or half-answered long sections. Cost: slightly more tokens per question.

## Known limits

- One label (one manufacturer) per drug; labels change, and there is no update pipeline yet.
- Keyword retrieval misses questions phrased with words the label doesn't use. The query expansion list in `lib/query.mjs` covers common cases only.
- The adverse event check is an LLM classifier. It is scored on 10 positives and 10 look-alike negatives; that is a small sample.
- The public demo can't tell a clinician from anyone else, and the rate limit is per server instance.
- Not medical advice. Information from labels only. No real patient data anywhere: every example is made up.

## What I'd do next

1. Weekly human review of the safety inbox and a "label updated" check against DailyMed.
2. Hybrid retrieval (keywords plus embeddings) once the corpus is more than 10 drugs.
3. Reviewer sign-off on every prompt change, using the eval table as the release gate.

## Run it

Live: `<your Vercel URL>` · Demo video (3 min): `<Loom link>` · Setup: [SETUP.md](SETUP.md)
