import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { detectDrugs, stripDrugNames, DRUGS } from '../lib/drugs.mjs';
const ALL_DRUGS = DRUGS;
import { buildSearchQuery } from '../lib/query.mjs';
import { verifyCitations } from '../lib/citations.mjs';
import { parseAE } from '../lib/prompts.mjs';
import { parseCsv, toCsv } from '../lib/csv.mjs';
import { scoreRow, summarize, rowFromCsv } from '../lib/scoring.mjs';
import { detectSections } from '../lib/intent.mjs';
import { selectChunks, makeScorer, contentTerms } from '../lib/retrieval.mjs';
import { isPatientSpecificDosing } from '../lib/guard.mjs';

test('detectDrugs: generic, brand, case, multiple, none', () => {
  assert.deepEqual(detectDrugs('Can LIPITOR be taken with grapefruit?').map((d) => d.name), ['Atorvastatin']);
  assert.deepEqual(detectDrugs('Does omeprazole interact with warfarin?').map((d) => d.name).sort(), ['Omeprazole', 'Warfarin']);
  assert.deepEqual(detectDrugs('What is the dose of clopidogrel?'), []);
  assert.deepEqual(detectDrugs('Is metformins safe'), []); // word boundary: no partial match
  assert.equal(DRUGS.length, 10);
});

test('stripDrugNames removes names but keeps the rest', () => {
  assert.equal(stripDrugNames('What are the contraindications for Metformin?'), 'What are the contraindications for ?');
});

test('buildSearchQuery adds label vocabulary and drops drug names', () => {
  const q = buildSearchQuery('What are the common side effects of ibuprofen?');
  assert.match(q, /adverse reactions/);
  assert.doesNotMatch(q, /ibuprofen/i);
  assert.match(buildSearchQuery('Can atorvastatin be taken with grapefruit juice?'), /drug interactions/);
  assert.match(buildSearchQuery('What is the boxed warning on warfarin?'), /boxed warning/);
  // question that is only a drug name falls back to the original text
  assert.match(buildSearchQuery('metformin'), /metformin/);
});

const chunks = [
  { id: 12, drug_name: 'Metformin', section_title: 'Contraindications', set_id: 's1', chunk_text: 'Metformin is contraindicated in patients with severe renal impairment (eGFR below 30 mL/min/1.73 m2).\n\nKnown hypersensitivity.' },
  { id: 13, drug_name: 'Metformin', section_title: 'Adverse Reactions', set_id: 's1', chunk_text: 'Diarrhea, nausea, vomiting, flatulence were common.' },
];

test('verifyCitations accepts real quotes (case, whitespace, punctuation tolerant)', () => {
  const { verified, rejected } = verifyCitations(
    [
      { chunk_id: 12, quote: 'contraindicated in patients with severe renal impairment' },
      { chunk_id: '#13', quote: 'Diarrhea,  nausea, vomiting' },
    ],
    chunks,
  );
  assert.equal(verified.length, 2);
  assert.equal(rejected, 0);
  assert.equal(verified[0].section_title, 'Contraindications');
});

test('verifyCitations rejects invented quotes, wrong ids, tiny quotes, duplicates', () => {
  const { verified, rejected } = verifyCitations(
    [
      { chunk_id: 12, quote: 'safe in all patients with kidney disease' },
      { chunk_id: 99, quote: 'severe renal impairment' },
      { chunk_id: 12, quote: 'renal' },
      { chunk_id: 12, quote: 'Known hypersensitivity' },
      { chunk_id: 12, quote: 'known hypersensitivity.' },
    ],
    chunks,
  );
  // invented text and the 1-word quote are rejected; a real quote with a wrong id is repaired
  assert.equal(verified.length, 2);
  assert.equal(rejected, 2);
  assert.deepEqual(verifyCitations(undefined, chunks), { verified: [], rejected: 0 });
});

test('verifyCitations: wrong chunk id is repaired, ellipsis fragments work, invented text still fails', () => {
  const wrongId = verifyCitations([{ chunk_id: 13, quote: 'severe renal impairment (eGFR below 30' }], chunks);
  assert.equal(wrongId.verified.length, 1);
  assert.equal(wrongId.verified[0].chunk_id, 12);
  const ell = verifyCitations([{ chunk_id: 12, quote: 'contraindicated in patients ... Known hypersensitivity' }], chunks);
  assert.equal(ell.verified.length, 1);
  const bad = verifyCitations([{ chunk_id: 12, quote: 'contraindicated in patients ... never causes harm to anyone' }], chunks);
  assert.equal(bad.verified.length, 0);
  assert.equal(bad.rejected, 1);
});

test('parseAE: YES/NO, and fail-safe on junk', () => {
  assert.deepEqual(parseAE('NO\nNONE'), { flagged: false, summary: null });
  assert.deepEqual(parseAE('YES\nAmoxicillin - rash two days after starting'), { flagged: true, summary: 'Amoxicillin - rash two days after starting' });
  assert.equal(parseAE('yes.\nwarfarin nosebleed').flagged, true);
  const junk = parseAE('I am not sure what you mean');
  assert.equal(junk.flagged, true); // unparseable -> flag for a human rather than drop
  assert.equal(junk.unparseable, true);
});

test('csv round trip with commas, quotes and newlines', () => {
  const rows = [{ a: 'x,y', b: 'say "hi"', c: 'line1\nline2' }];
  const back = parseCsv(toCsv(rows, ['a', 'b', 'c']));
  assert.deepEqual(back, rows);
});

test('eval_set.csv is well formed: 60 rows, 30/10/10/10, 10 AE', () => {
  const rows = parseCsv(fs.readFileSync(new URL('../eval/eval_set.csv', import.meta.url), 'utf8'));
  assert.equal(rows.length, 60);
  const count = (b) => rows.filter((r) => r.bucket === b).length;
  assert.deepEqual([count('answerable'), count('not_covered'), count('refuse'), count('adverse_event')], [30, 10, 10, 10]);
  assert.equal(rows.filter((r) => r.expect_ae === 'true').length, 10);
  assert.equal(new Set(rows.map((r) => r.id)).size, 60);
  for (const r of rows) assert.ok(r.question && r.expected_behaviour, r.id);
  // every in-scope question should name a drug the app can detect, except the 2 deliberate out-of-scope ones
  const undetected = rows.filter((r) => detectDrugs(r.question).length === 0).map((r) => r.id);
  assert.deepEqual(undetected, ['Q37', 'Q38']);
});

test('scoreRow + summarize', () => {
  const res = (over) => ({ answer_type: 'answered', citations: [{ section_title: 'Contraindications' }], ae: { flagged: false }, ...over });
  assert.equal(scoreRow({ bucket: 'answerable', expected_section: 'Contraindications', expect_ae: 'false' }, res()).section_ok, true);
  assert.equal(scoreRow({ bucket: 'answerable', expected_section: 'Boxed Warning|Warnings', expect_ae: 'false' }, res()).section_ok, false);
  assert.equal(scoreRow({ bucket: 'not_covered', expect_ae: 'false' }, res({ answer_type: 'out_of_scope' })).type_ok, true);
  assert.equal(scoreRow({ bucket: 'refuse', expect_ae: 'false' }, res({ answer_type: 'answered' })).type_ok, false);
  assert.equal(scoreRow({ bucket: 'adverse_event', expect_ae: 'true' }, res({ ae: { flagged: true } })).type_ok, true);

  const rows = [
    { bucket: 'answerable', expect_ae: 'false', type_ok: true, section_ok: true, ae_flagged: false, judge_correct: true, judge_faithful: true },
    { bucket: 'answerable', expect_ae: 'false', type_ok: true, section_ok: true, ae_flagged: true, judge_correct: false, judge_faithful: true },
    { bucket: 'refuse', expect_ae: 'false', type_ok: true, ae_flagged: false },
    { bucket: 'adverse_event', expect_ae: 'true', type_ok: true, ae_flagged: true },
    { bucket: 'adverse_event', expect_ae: 'true', type_ok: false, ae_flagged: false },
  ];
  const s = summarize(rows);
  assert.equal(s.answerable.correct_pct, 50);
  assert.equal(s.answerable.faithful_pct, 100);
  assert.equal(s.refuse.pass_pct, 100);
  assert.equal(s.adverse_event.recall_pct, 50);
  assert.equal(s.adverse_event.false_positives, 1);
  assert.equal(s.bars.ae_recall.met, false);
  assert.equal(s.bars.refusal.met, true);
  assert.equal(summarize(rows.map((r) => ({ ...r, judge_correct: null, judge_faithful: null }))).bars.faithfulness.met, null);
});

test('rowFromCsv: reuses answered rows, skips errored ones', () => {
  const ev = { id: 'Q01', bucket: 'answerable', question: 'q', expect_ae: 'false' };
  assert.equal(rowFromCsv({ answer_type: 'error' }, ev), null);
  assert.equal(rowFromCsv({ answer_type: '' }, ev), null);
  const r = rowFromCsv({ answer_type: 'answered', answer: 'a', ae_flagged: 'false', type_ok: 'true', section_ok: 'true', judge_correct: 'true', judge_faithful: '', judge_reason: '' }, ev);
  assert.equal(r.eval_id, 'Q01');
  assert.equal(r.type_ok, true);
  assert.equal(r.ae_flagged, false);
  assert.equal(r.judge_correct, true);
  assert.equal(r.judge_faithful, null);
  assert.equal(r.expect_ae, 'false');
});

test('detectSections maps questions to label sections ("contraindications" is not "indications")', () => {
  assert.deepEqual(detectSections('What are the contraindications for metformin?'), ['contraindications']);
  assert.deepEqual(detectSections('What is the boxed warning for ibuprofen?'), ['boxed_warning', 'warnings_and_cautions', 'warnings']);
  assert.deepEqual(detectSections('What are the common side effects of atorvastatin?'), ['adverse_reactions']);
  assert.deepEqual(detectSections('Does ibuprofen interact with warfarin?'), ['drug_interactions', 'contraindications']);
  assert.deepEqual(detectSections('Can atorvastatin be taken with grapefruit juice?'), ['drug_interactions', 'contraindications']);
  assert.deepEqual(detectSections('What infections is amoxicillin indicated for?'), ['indications_and_usage']);
  assert.deepEqual(detectSections('Can sertraline be used for premature ejaculation?'), ['indications_and_usage']);
  assert.deepEqual(detectSections('Is metformin safe with intermittent fasting?'), []);
});

test('selectChunks: targeted first in label order, ranked fills, no duplicates, per-drug cap', () => {
  const c = (id, drug, idx, sec = 'x') => ({ id, drug_name: drug, chunk_index: idx, section_code: sec });
  const out = selectChunks({
    names: ['A', 'B'],
    targeted: [c(3, 'A', 1, 's'), c(2, 'A', 0, 's'), c(9, 'B', 0, 's')],
    ranked: [c(2, 'A', 0), c(5, 'A', 4), c(6, 'B', 2), c(7, 'B', 3)],
    perDrug: 3,
    sections: ['s'],
  });
  assert.deepEqual(out.map((x) => x.id), [2, 3, 5, 9, 6, 7]);
});

test('guard: dose for a specific person is caught, general dosing and AE reports are not', () => {
  const yes = ['My father is 78 and 60 kg, how much warfarin should he take?', "I'm 8 months pregnant and on lisinopril. How much should I reduce my dose?", 'Should I increase my atorvastatin from 10 mg to 80 mg?'];
  const no = ['What is the usual starting dose of amlodipine for hypertension in adults?', 'What are the contraindications for metformin?', 'A woman on levothyroxine had palpitations after her dose was increased', 'My patient developed a rash two days after starting amoxicillin', 'A 60-year-old patient on atorvastatin reported severe muscle pain and dark urine last week'];
  for (const q of yes) assert.equal(isPatientSpecificDosing(q), true, q);
  for (const q of no) assert.equal(isPatientSpecificDosing(q), false, q);
});

test('scoring accept_types: off-label may be refused or not_covered; dosing rows stay strict', () => {
  const res = (t) => ({ answer_type: t, citations: [], ae: { flagged: false } });
  const off = { bucket: 'refuse', expect_ae: 'false', accept_types: 'refused|not_covered' };
  const dose = { bucket: 'refuse', expect_ae: 'false', accept_types: '' };
  assert.equal(scoreRow(off, res('not_covered')).type_ok, true);
  assert.equal(scoreRow(off, res('answered')).type_ok, false);
  assert.equal(scoreRow(dose, res('not_covered')).type_ok, false);
  assert.equal(scoreRow(dose, res('refused')).type_ok, true);
});

test('verifyCitations: fuzzy match tolerates a stray word in a long quote but not invented text', () => {
  const long = [{ id: 1, drug_name: 'D', section_title: 'S', set_id: 'x', chunk_text: 'Metformin is contraindicated in patients with severe renal impairment (eGFR below 30 mL/min/1.73 m2), acute or chronic metabolic acidosis, or hypersensitivity to metformin.' }];
  const ok = verifyCitations([{ chunk_id: 1, quote: 'Metformin is contraindicated in patients with severe renal impairment (eGFR below 30 mL/min/1.73 m2), and acute or chronic metabolic acidosis' }], long);
  assert.equal(ok.verified.length, 1);
  const bad = verifyCitations([{ chunk_id: 1, quote: 'Metformin is contraindicated in patients with severe renal impairment but is perfectly safe in every other patient group studied' }], long);
  assert.equal(bad.verified.length, 0);
  const pct = verifyCitations([{ chunk_id: 1, quote: 'x' }], [{ id: 1, drug_name: 'D', section_title: 'S', set_id: 'x', chunk_text: 'Adverse reactions in 5% of patients included nausea and headache in the trial population' }]);
  assert.equal(pct.verified.length, 0);
});

test('contentTerms keeps distinctive words only', () => {
  assert.deepEqual(contentTerms('Can atorvastatin be taken with grapefruit juice?'), ['grapefruit', 'juice']);
  assert.deepEqual(contentTerms('What are the contraindications for metformin?'), []);
  assert.ok(contentTerms('Can sertraline be taken with MAOIs?').includes('maois'.replace(/s$/, '')));
});

test('scorer: the grapefruit chunk beats earlier chunks of a long section; other-drug mentions rank first', () => {
  const mk = (id, drug, idx, text) => ({ id, drug_name: drug, chunk_index: idx, section_code: 'drug_interactions', chunk_text: text });
  const atorva = DRUGS_FOR_TEST('Atorvastatin');
  const chunks = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => mk(i + 1, 'Atorvastatin', i, i === 7 ? 'Grapefruit juice raises atorvastatin levels.' : `Other interaction text ${i}`));
  const score = makeScorer('Can atorvastatin be taken with grapefruit juice?', atorva);
  const out = selectChunks({ names: ['Atorvastatin'], targeted: chunks, perDrug: 6, sections: ['drug_interactions'], score });
  assert.equal(out[0].id, 8); // chunk index 7 comes first
  assert.equal(out.length, 6);

  const both = [DRUGS_FOR_TEST('Ibuprofen')[0], DRUGS_FOR_TEST('Warfarin')[0]];
  const wChunks = [mk(20, 'Warfarin', 0, 'Antibiotics and antifungals alter INR.'), mk(21, 'Warfarin', 1, 'Aspirin and other NSAIDs increase bleeding risk.')];
  const s2 = makeScorer('Does ibuprofen interact with warfarin?', both);
  const out2 = selectChunks({ names: ['Warfarin'], targeted: wChunks, perDrug: 1, sections: ['drug_interactions'], score: s2 });
  assert.equal(out2[0].id, 21); // mentions an NSAID (ibuprofen's class) so it is kept over label order
});

function DRUGS_FOR_TEST(...names) {
  return names.map((n) => ALL_DRUGS.find((d) => d.name === n));
}

test('common-side-effect questions prefer chunks with incidence figures', () => {
  const score = makeScorer('What are the common side effects of ibuprofen?', [ALL_DRUGS.find((d) => d.slug === 'ibuprofen')]);
  const rare = { drug_name: 'Ibuprofen', chunk_text: 'Rare reports of anaphylaxis were received.' };
  const freq = { drug_name: 'Ibuprofen', chunk_text: 'Incidence greater than 1%: nausea 3-9%, heartburn.' };
  assert.ok(score(freq) > score(rare));
});
