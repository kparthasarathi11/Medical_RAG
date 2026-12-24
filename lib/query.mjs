import { stripDrugNames } from './drugs.mjs';

// Doctors say "side effects"; labels say "Adverse Reactions". Add the label's words
// so keyword search finds the right section. Extend this list as your evals show misses.
const EXPANSIONS = [
  [/side[- ]?effects?|adverse|reaction/i, 'adverse reactions'],
  [/interact|together with|combined with|taken with|take with|concomitant|co-?administ/i, 'drug interactions'],
  [/\bdos(e|es|ing|age)\b|how much|how often|starting|initial|maximum|titrat/i, 'dosage and administration'],
  [/pregnan|breast ?feed|lactat|nursing/i, 'pregnancy lactation use in specific populations'],
  [/children|pediatric|paediatric|infant|neonat/i, 'pediatric use'],
  [/elderly|geriatric|older/i, 'geriatric use'],
  [/kidney|renal|liver|hepatic/i, 'use in specific populations'],
  [/boxed|black ?box/i, 'boxed warning'],
  [/contraindicat|should not (be )?(take|use)|must not/i, 'contraindications'],
  [/\bindicat|used for|use for|treat\b|treats\b|what is .* for/i, 'indications and usage'],
  [/overdos/i, 'overdosage'],
  [/warning|precaution|risk|safe/i, 'warnings and precautions'],
  [/how does .* work|mechanism/i, 'mechanism of action clinical pharmacology'],
];

/** Text sent to the search function: question minus drug names, plus label vocabulary. */
export function buildSearchQuery(question) {
  const stripped = stripDrugNames(question);
  const base = stripped.length >= 3 ? stripped : String(question ?? '');
  const extra = EXPANSIONS.filter(([re]) => re.test(question)).map(([, add]) => add);
  return [base, ...extra].join(' ').trim();
}
