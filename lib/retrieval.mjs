import { DRUGS, stripDrugNames } from './drugs.mjs';

// Words that name a section or are just question filler: they don't help pick a chunk.
const STOP = new Set(('what whats are the for does with this that can taken take label common most used uses usual dose doses dosing dosage ' +
  'starting side effects effect adverse reactions reaction boxed warning warnings contraindication contraindications contraindicated indicated ' +
  'indication indications interact interacts interaction interactions together patient patients should would could given give safe about when ' +
  'which have has been will from into than then they them their there your you how many much often long people someone anyone mention mentions ' +
  'list tell does did not any all and or is it its be do if of in on to by as at an a').split(' '));

const stem = (w) => (w.length > 5 ? w.replace(/(ing|ed|es|s)$/, '') : w.replace(/s$/, ''));

/** Distinctive words in a question (grapefruit, maois, turmeric...), minus drug names and filler. */
export function contentTerms(question) {
  const words = stripDrugNames(question).toLowerCase().match(/[a-z0-9]{4,}/g) ?? [];
  return [...new Set(words.filter((w) => !STOP.has(w)).map(stem))].filter((w) => w.length >= 4);
}

/**
 * Returns score(chunk): how many distinctive question words appear in the chunk, plus
 * mentions of the OTHER drug(s) named in the question (so "ibuprofen with warfarin" finds the
 * warfarin/anticoagulant lines inside ibuprofen's interaction chunks, and the reverse).
 */
export function makeScorer(question, drugs) {
  const terms = contentTerms(question);
  const others = (name) =>
    drugs.filter((d) => d.name !== name).flatMap((d) => [...d.aliases, ...(d.related ?? [])].map((t) => t.toLowerCase()));
  const wantsCommon = /\b(common|commonly|frequent|frequently)\b/i.test(question);
  return (chunk) => {
    const text = String(chunk.chunk_text).toLowerCase();
    let score = 0;
    // "Common" side-effect questions: prefer chunks that give incidence figures over rare/postmarketing lists.
    if (wantsCommon && /incidence|frequent|greater than 1|[0-9]\s?%|percent/.test(text)) score += 1;
    for (const t of terms) if (text.includes(t)) score += 1;
    for (const t of others(chunk.drug_name)) if (text.includes(t)) score += 2;
    return score;
  };
}

// Combine "whole section" chunks (targeted) with keyword-ranked chunks, per drug.
// Targeted chunks come first (most relevant, then label order); ranked chunks fill remaining slots.
export function selectChunks({ names, targeted = [], ranked = [], perDrug, sections = [], score = () => 0 }) {
  const out = [];
  const seen = new Set();
  for (const name of names) {
    const mine = [];
    const t = targeted
      .filter((c) => c.drug_name === name)
      .map((c) => ({ c, s: score(c) }))
      .sort((a, b) => b.s - a.s || sections.indexOf(a.c.section_code) - sections.indexOf(b.c.section_code) || a.c.chunk_index - b.c.chunk_index)
      .map((x) => x.c);
    for (const c of [...t, ...ranked.filter((c) => c.drug_name === name)]) {
      if (mine.length >= perDrug) break;
      if (seen.has(c.id)) continue;
      seen.add(c.id);
      mine.push(c);
    }
    out.push(...mine);
  }
  return out;
}
