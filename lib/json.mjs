// Parse a model's JSON reply, tolerating ```json fences or text around the object.
export function parseJsonLoose(text) {
  const t = String(text ?? '').trim();
  try {
    return JSON.parse(t);
  } catch {
    const a = t.indexOf('{');
    const b = t.lastIndexOf('}');
    if (a >= 0 && b > a) return JSON.parse(t.slice(a, b + 1));
    throw new Error('no JSON object in reply');
  }
}
