# Setup and deploy (about 45 minutes)

You need: a computer with Python 3 and Node 20.6+, a free [Groq](https://console.groq.com/keys) API key, a free [Supabase](https://supabase.com) account, a GitHub account and a [Vercel](https://vercel.com) account.

## 1. Download the 10 FDA labels (on your computer)

```bash
python3 scripts/download_labels.py
```

This saves `data/labels/<drug>.json` for metformin, atorvastatin, amlodipine, lisinopril, levothyroxine, omeprazole, sertraline, amoxicillin, ibuprofen and warfarin. It picks one single-ingredient prescription label per drug and prints a table (set_id, date, sections, size, manufacturer). No API key needed.

If a drug fails, open `https://api.fda.gov/drug/label.json?search=openfda.generic_name:%22warfarin%22&limit=25` in your browser (change the drug), save the page as `data/labels/warfarin.json`, and carry on. The ingest script picks the best label out of that file.

Check what will be loaded, without touching the database:

```bash
python3 scripts/ingest_labels.py --dry-run
```

You should see all 10 drugs, each with Indications, Dosage, Contraindications, Warnings, Adverse Reactions and Drug Interactions. If a drug has far fewer sections, look at that file before going on.

## 2. Create the Supabase project

1. supabase.com > New project (free tier is fine). Save the database password somewhere.
2. **SQL Editor > New query**, paste the whole of `supabase/schema.sql`, click **Run**. It is safe to run twice.
3. **Project Settings > API**: copy the **Project URL** and the **service_role** key (not the anon key). Keep the service_role key secret: it bypasses row security. It only ever goes in server-side environment variables.

## 3. Load the labels into Supabase

```bash
export SUPABASE_URL="https://YOUR-PROJECT.supabase.co"
export SUPABASE_SERVICE_ROLE_KEY="paste-service-role-key"
python3 scripts/ingest_labels.py
```

Check in the SQL Editor: `select drug_name, count(*) from label_chunks group by 1 order by 1;` should list 10 drugs.

## 4. Run it locally

```bash
cp .env.example .env.local      # then fill in the values (see the table below)
npm install
npm run dev                     # http://localhost:3000
npm test                        # offline unit tests, no keys needed
```

Try the four example chips. Then ask about a drug that is not one of the 10: it must refuse.

## 5. Put it on GitHub

```bash
git init && git add . && git commit -m "MedInfo Assistant"
git branch -M main
git remote add origin https://github.com/YOUR-USER/medinfo-assistant.git
git push -u origin main
```

`.env.local` is in `.gitignore`, so your keys are not pushed.

## 6. Deploy on Vercel

1. vercel.com > Add New > Project > import the GitHub repo. Framework preset: Next.js (auto-detected). Leave the build settings alone.
2. Before clicking Deploy, open **Environment Variables** and add these (Production, Preview and Development):

| Name | Value | Notes |
|---|---|---|
| `GROQ_API_KEY` | your Groq key | server-side only |
| `GROQ_MODEL` | `llama-3.3-70b-versatile` | optional, this is the default |
| `SUPABASE_URL` | `https://YOUR-PROJECT.supabase.co` | |
| `SUPABASE_SERVICE_ROLE_KEY` | the service_role key | server-side only. Never prefix with `NEXT_PUBLIC_` |
| `ADMIN_PASSWORD` | a password you choose | protects `/safety`. If unset, `/safety` is locked |

3. Deploy. Open the URL, ask a question, then open `/safety` (any username, your `ADMIN_PASSWORD`) after sending an adverse event message such as "My patient developed a rash two days after starting amoxicillin".

`GROQ_JUDGE_MODEL` is only used by the eval script on your computer, so it does not need to be on Vercel.

## 7. Run the evals (publishes the /evals page)

Before the first run, look at `eval/eval_set.csv` and edit anything you disagree with. These are your 60 questions and you will be asked about them in interviews. Rows Q31 to Q40 and Q04, Q16, Q20, Q27 depend on what is in the real label text, so check them against your downloaded labels (Q40 is marked VERIFY). Edit before the first scored run, not after.

```bash
npm run evals -- --limit 5     # smoke test first
npm run evals                  # full run, 60 questions
```

`.env.local` needs `GROQ_API_KEY`, `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`. For a fairer judge, set `GROQ_JUDGE_MODEL` to a different model from `GROQ_MODEL`.

The run prints a summary, saves it to Supabase (so `/evals` shows it) and writes `eval/results_<time>.csv`. Then:

1. Score the answerable rows by hand: fill `human_correct` with `true` or `false` in that CSV.
2. `npm run evals -- --compare eval/results_<time>.csv` shows where the LLM judge and you disagree and stores the agreement figure on `/evals`.

Groq's free tier has per-minute token limits, so a full run can take 20 to 30 minutes. The script retries automatically. Raise `EVAL_DELAY_MS` if you still see rate-limit errors.

Every time you change a prompt, bump `PROMPT_VERSION` in `lib/config.mjs`, re-run, and keep a table of version and score. That table is your interview story.

## Troubleshooting

- **`/safety` says "locked"**: `ADMIN_PASSWORD` is not set on Vercel. Add it and redeploy.
- **Every answer says "The label doesn't cover this"**: the labels are not loaded (step 3) or the drug names in `label_chunks.drug_name` don't match (they must read `Metformin`, `Warfarin`, etc.).
- **"The safety check is unavailable"**: the app refuses to answer when the adverse event check fails. Usually a bad `GROQ_API_KEY` or a Groq rate limit.
- **Answers keep getting downgraded to "couldn't match a supporting quote"**: the model is paraphrasing instead of copying. Check `citations_rejected` in `questions_log`, then tighten rule 3 in `lib/prompts.mjs`.
