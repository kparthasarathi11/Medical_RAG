// The 10 drugs in scope. `name` must match label_chunks.drug_name (see scripts/ingest_labels.py).
export const DRUGS = [
  { slug: 'metformin', related: ['biguanide'], name: 'Metformin', aliases: ['metformin', 'glucophage'] },
  { slug: 'atorvastatin', related: ['statin', 'statins'], name: 'Atorvastatin', aliases: ['atorvastatin', 'lipitor'] },
  { slug: 'amlodipine', related: ['calcium channel'], name: 'Amlodipine', aliases: ['amlodipine', 'norvasc'] },
  { slug: 'lisinopril', related: ['ace inhibitor', 'ace inhibitors'], name: 'Lisinopril', aliases: ['lisinopril', 'zestril', 'prinivil'] },
  { slug: 'levothyroxine', related: ['thyroid'], name: 'Levothyroxine', aliases: ['levothyroxine', 'synthroid', 'levoxyl', 'euthyrox'] },
  { slug: 'omeprazole', related: ['proton pump', 'ppi'], name: 'Omeprazole', aliases: ['omeprazole', 'prilosec'] },
  { slug: 'sertraline', related: ['ssri', 'ssris', 'serotonin'], name: 'Sertraline', aliases: ['sertraline', 'zoloft'] },
  { slug: 'amoxicillin', related: ['penicillin', 'penicillins'], name: 'Amoxicillin', aliases: ['amoxicillin', 'amoxil'] },
  { slug: 'ibuprofen', related: ['nsaid', 'nsaids', 'nonsteroidal'], name: 'Ibuprofen', aliases: ['ibuprofen', 'advil', 'motrin'] },
  { slug: 'warfarin', related: ['coumarin', 'anticoagulant', 'anticoagulants', 'inr'], name: 'Warfarin', aliases: ['warfarin', 'coumadin', 'jantoven'] },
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
