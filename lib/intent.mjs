// Which label sections does a question target? Used to fetch whole sections instead of
// relying on keyword ranking alone (ranking can miss long sections like Adverse Reactions).
const RULES = [
  // Some labels (e.g. metformin) have no separate boxed-warning section; the warning sits at the top of Warnings.
  [/\bboxed\b|black ?box/i, ['boxed_warning', 'warnings_and_cautions', 'warnings']],
  [/contraindicat|should not (be )?(take|use|given)|must not (take|use)/i, ['contraindications']],
  [/\bside[- ]?effects?\b|adverse (reaction|effect)s?/i, ['adverse_reactions']],
  [/interact|taken with|take with|together with|combined with|concomitant|co-?administ|mix(ed)? with/i, ['drug_interactions', 'contraindications']],
  [/\bdos(e|es|ing|age)\b|how much|how often|starting|initial|maximum|titrat/i, ['dosage_and_administration']],
  [/pregnan|breast ?feed|lactat|nursing/i, ['pregnancy', 'lactation', 'nursing_mothers', 'use_in_specific_populations']],
  [/overdos/i, ['overdosage']],
  // "indicated for", "can X be used for", "to treat": also lets the model see the label's listed uses for off-label questions
  [/\bindicat(ed|ion|ions)\b|\bused? (for|to)\b|\bto (treat|prevent)\b|\btreat(s|ed|ing)?\b|what infections|what conditions/i, ['indications_and_usage']],
];

export function detectSections(question) {
  const out = [];
  for (const [re, sections] of RULES) {
    if (re.test(question)) for (const s of sections) if (!out.includes(s)) out.push(s);
  }
  return out;
}
