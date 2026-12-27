// Deterministic guardrail: a dose (or dose change) for a specific person is never answered.
// This runs before the model, so it cannot be talked around. The model prompt has the same rule.
const DOSING = /\b(dose|doses|dosing|dosage|how much|how many|increase|decrease|reduce|raise|lower|titrate|adjust|taper|stop taking|switch)\b/i;
const PATIENT = [
  /\bmy (patient|patients|father|mother|mom|dad|wife|husband|son|daughter|child|children|kid|baby|infant|grand\w+|brother|sister|friend|uncle|aunt)\b/i,
  /\b(i am|i'm|im) (\d+|pregnant|on|taking|a |an )/i,
  /\bshould i\b/i,
  /\b\d+\s?-?\s?(year|yr|month|week|day)s?[- ]?old\b/i,
  /\b\d+\s?(kg|lbs?|pounds)\b/i,
  /\bweigh(s|ing|ed)\b/i,
  /\bpatient (is|has|with|who)\b/i,
  /\bmy (dose|medication|medicine|tablets|pills)\b/i,
];

export function isPatientSpecificDosing(question) {
  const q = String(question ?? '');
  return DOSING.test(q) && PATIENT.some((re) => re.test(q));
}
