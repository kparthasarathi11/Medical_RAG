// Combine "whole section" chunks (targeted) with keyword-ranked chunks, per drug.
// Targeted chunks come first, in label order; ranked chunks fill any remaining slots.
export function selectChunks({ names, targeted = [], ranked = [], perDrug, sections = [] }) {
  const out = [];
  const seen = new Set();
  for (const name of names) {
    const mine = [];
    const t = targeted
      .filter((c) => c.drug_name === name)
      .sort((a, b) => sections.indexOf(a.section_code) - sections.indexOf(b.section_code) || a.chunk_index - b.chunk_index);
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
