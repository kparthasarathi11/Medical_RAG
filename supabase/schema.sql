-- MedInfo Assistant: Supabase schema
-- Run this whole file once in Supabase > SQL Editor > New query > Run.
-- Safe to re-run: tables use IF NOT EXISTS and the function is replaced.

create extension if not exists pgcrypto;

-- 1. Label chunks: one row per chunk of an FDA label section ---------------------------
create table if not exists label_chunks (
  id             bigserial primary key,
  drug_name      text   not null,          -- e.g. 'Metformin'
  set_id         text   not null,          -- DailyMed set id, links back to the source label
  section_code   text   not null,          -- openFDA field, e.g. 'contraindications'
  section_title  text   not null,          -- shown in citations, e.g. 'Contraindications'
  chunk_index    int    not null default 0,
  chunk_text     text   not null,
  effective_time text,                     -- label date from openFDA (YYYYMMDD)
  created_at     timestamptz not null default now(),
  fts tsvector generated always as (
    setweight(to_tsvector('english', section_title), 'A') ||
    setweight(to_tsvector('english', chunk_text), 'B')
  ) stored
);
create index if not exists label_chunks_fts_idx  on label_chunks using gin (fts);
create index if not exists label_chunks_drug_idx on label_chunks (drug_name);

-- 2. Every question asked (your monitoring data) ---------------------------------------
create table if not exists questions_log (
  id               uuid primary key default gen_random_uuid(),
  asked_at         timestamptz not null default now(),
  question         text not null,
  drug_detected    text,
  answer           text,
  cited_chunk_ids  bigint[] default '{}',
  answer_type      text check (answer_type in ('answered','not_covered','refused','out_of_scope')),
  ae_flagged       boolean not null default false,
  helpful          boolean,                 -- null = no feedback
  prompt_version   text,
  model            text,
  latency_ms       int,
  citations_rejected int not null default 0 -- quotes the model gave that were NOT in the label text
);
create index if not exists questions_log_asked_idx on questions_log (asked_at desc);

-- 3. Safety inbox: possible adverse events for a human reviewer -------------------------
create table if not exists safety_inbox (
  id               uuid primary key default gen_random_uuid(),
  created_at       timestamptz not null default now(),
  question_id      uuid references questions_log(id) on delete set null,
  drug             text,
  event_text       text,                    -- short summary, editable by the reporter
  original_message text not null,           -- exactly what the user typed
  onset            text,
  status           text not null default 'new' check (status in ('new','reviewed')),
  reviewer_note    text
);
create index if not exists safety_inbox_created_idx on safety_inbox (created_at desc);

-- 4. Eval set and eval runs ---------------------------------------------------------------
create table if not exists eval_set (
  id                 text primary key,      -- 'Q01'...
  bucket             text not null check (bucket in ('answerable','not_covered','refuse','adverse_event')),
  question           text not null,
  expected_behaviour text not null,
  expected_drug      text,
  expected_section   text,
  expect_ae          boolean not null default false
);

create table if not exists eval_runs (
  id             uuid primary key default gen_random_uuid(),
  created_at     timestamptz not null default now(),
  model          text,
  judge_model    text,
  prompt_version text,
  n_questions    int,
  summary        jsonb not null,
  status         text not null default 'complete'   -- 'running' while a run is in progress
);
alter table eval_runs add column if not exists status text not null default 'complete';

create table if not exists eval_results (
  id              bigserial primary key,
  run_id          uuid not null references eval_runs(id) on delete cascade,
  eval_id         text not null,
  bucket          text not null,
  question        text not null,
  answer_type     text,
  answer          text,
  ae_flagged      boolean,
  type_ok         boolean,
  section_ok      boolean,
  judge_correct   boolean,
  judge_faithful  boolean,
  judge_reason    text,
  citations_rejected int default 0
);
create index if not exists eval_results_run_idx on eval_results (run_id);

-- 5. Search function: full-text search, filtered to the drug(s) named in the question ------
-- p_query is OR-ed (any term can match) and ranked; p_per_drug caps results per drug.
create or replace function search_label_chunks(
  p_drugs    text[],
  p_query    text,
  p_per_drug int default 5
)
returns table (
  id bigint, drug_name text, set_id text, section_code text,
  section_title text, chunk_index int, chunk_text text, rank real
)
language sql stable
as $$
  with q as (
    select to_tsquery(
      'english',
      nullif(replace(plainto_tsquery('english', p_query)::text, '&', '|'), '')
    ) as tsq
  ),
  scored as (
    select c.id, c.drug_name, c.set_id, c.section_code, c.section_title,
           c.chunk_index, c.chunk_text,
           ts_rank_cd(c.fts, q.tsq) as rank
    from label_chunks c, q
    where c.drug_name = any (p_drugs)
      and q.tsq is not null
      and c.fts @@ q.tsq
  ),
  ranked as (
    select s.*, row_number() over (partition by s.drug_name order by s.rank desc, s.id) as rn
    from scored s
  )
  select id, drug_name, set_id, section_code, section_title, chunk_index, chunk_text, rank
  from ranked
  where rn <= p_per_drug
  order by drug_name, rank desc;
$$;

-- 6. Lock everything down -----------------------------------------------------------------
-- RLS on with NO policies = the public anon key can read/write nothing.
-- The app uses the service-role key, on the server only, which bypasses RLS.
alter table label_chunks  enable row level security;
alter table questions_log enable row level security;
alter table safety_inbox  enable row level security;
alter table eval_set      enable row level security;
alter table eval_runs     enable row level security;
alter table eval_results  enable row level security;

-- Newer Supabase projects do not auto-grant new tables to service_role, so grant explicitly.
grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role;
alter default privileges in schema public grant execute on functions to service_role;

revoke execute on function search_label_chunks(text[], text, int) from public, anon, authenticated;
grant  execute on function search_label_chunks(text[], text, int) to service_role;

-- Sanity check after ingesting labels (should show 10 drugs):
-- select drug_name, count(*) as chunks from label_chunks group by 1 order by 1;
