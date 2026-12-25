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
| `GROQ_MODEL` | `openai/gpt-oss-120b` | optional, this is the default |
| `SUPABASE_URL` | `https://YOUR-PROJECT.supabase.co` | |
| `SUPABASE_SERVICE_ROLE_KEY` | the service_role key | server-side only. Never prefix with `NEXT_PUBLIC_` |
| `ADMIN_PASSWORD` | a password you choose | protects `/safety`. If unset, `/safety` is locked |

3. Deploy. Open the URL, ask a question, then open `/safety` (any username, your `ADMIN_PASSWORD`) after sending an adverse event message such as "My patient developed a rash two days after starting amoxicillin".

`GROQ_JUDGE_MODEL` is only used by the eval script on your computer, so it does not need to be on Vercel.

## 7. Run the evals from the website (publishes the /evals page)

Before the first run, read `eval/eval_set.csv` and edit anything you disagree with (on GitHub: open the file, click the pencil, commit). These are your 60 questions and you will be asked about them in interviews. Q31 to Q40 and Q04, Q16, Q20, Q27 depend on what is in the real label text, so check them against your labels (Q40 is marked VERIFY). Edit before the first scored run, not after.

Add these on Vercel (Settings > Environment Variables), then redeploy:

| Name | Value |
|---|---|
| `GROQ_AE_MODEL` | `openai/gpt-oss-20b` (safety check on its own model and rate limit) |
| `GROQ_JUDGE_MODEL` | `openai/gpt-oss-20b` (the grader; a different model from the answer model is fairer) |

Then open `https://YOUR-SITE.vercel.app/evals/run` (any username, your `ADMIN_PASSWORD`):

1. Type `5` in the box and press **Start new run** as a smoke test, or leave it blank for all 60.
2. Keep the tab open. It runs one question at a time and shows ok, miss or error per row.
3. **Pause** any time. If rows show `error` (usually a Groq rate limit), press **Retry errors and continue**.
4. When all rows are done, press **Publish to /evals**. A run with errors is never published unless you choose "Publish anyway".

Groq's free tier has per-minute and per-day limits (the daily cap can be as low as 100 requests per model), so a full run may need to be spread over a day or done on the Developer tier. Check your limits at console.groq.com/settings/limits.

Every time you change a prompt, bump `PROMPT_VERSION` in `lib/config.mjs`, re-run, and keep a table of version and score. That table is your interview story.

Optional, on your own computer: `npm run evals` does the same thing from the command line and also writes a CSV for hand scoring (fill `human_correct`, then `npm run evals -- --compare <file>`).

## Troubleshooting

- **`/safety` says "locked"**: `ADMIN_PASSWORD` is not set on Vercel. Add it and redeploy.
- **Every answer says "The label doesn't cover this"**: the labels are not loaded (step 3) or the drug names in `label_chunks.drug_name` don't match (they must read `Metformin`, `Warfarin`, etc.).
- **"The safety check is unavailable"**: the app refuses to answer when the adverse event check fails. Usually a bad `GROQ_API_KEY` or a Groq rate limit.
- **Answers keep getting downgraded to "couldn't match a supporting quote"**: the model is paraphrasing instead of copying. Check `citations_rejected` in `questions_log`, then tighten rule 3 in `lib/prompts.mjs`.
