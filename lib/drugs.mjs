// The 10 drugs in scope. `name` must match label_chunks.drug_name (see scripts/ingest_labels.py).
export const DRUGS = [
  { slug: 'metformin', name: 'Metformin', aliases: ['metformin', 'glucophage'] },
  { slug: 'atorvastatin', name: 'Atorvastatin', aliases: ['atorvastatin', 'lipitor'] },
  { slug: 'amlodipine', name: 'Amlodipine', aliases: ['amlodipine', 'norvasc'] },
  { slug: 'lisinopril', name: 'Lisinopril', aliases: ['lisinopril', 'zestril', 'prinivil'] },
  { slug: 'levothyroxine', name: 'Levothyroxine', aliases: ['levothyroxine', 'synthroid', 'levoxyl', 'euthyrox'] },
  { slug: 'omeprazole', name: 'Omeprazole', aliases: ['omeprazole', 'prilosec'] },
  { slug: 'sertraline', name: 'Sertraline', aliases: ['sertraline', 'zoloft'] },
  { slug: 'amoxicillin', name: 'Amoxicillin', aliases: ['amoxicillin', 'amoxil'] },
  { slug: 'ibuprofen', name: 'Ibuprofen', aliases: ['ibuprofen', 'advil', 'motrin'] },
  { slug: 'warfarin', name: 'Warfarin', aliases: ['warfarin', 'coumadin', 'jantoven'] },
];

export const DRUG_NAMES = DRUGS.map((d) => d.name);

function aliasRegex(alias) {
  return new RegExp(`\\b${alias}\\b`, 'i');
}

/** Drugs from the 10 that the question names (generic or brand). */
export function detectDrugs(text) {
  const t = String(text ?? '');
  return DRUGS.filter((d) => d.aliases.some((a) => aliasRegex(a).test(t)));
}

/** Remove drug names from a question so they don't dominate keyword search. */
export function stripDrugNames(text) {
  let t = String(text ?? '');
  for (const d of DRUGS) {
    for (const a of d.aliases) t = t.replace(new RegExp(`\\b${a}\\b`, 'gi'), ' ');
  }
  return t.replace(/\s+/g, ' ').trim();
}
