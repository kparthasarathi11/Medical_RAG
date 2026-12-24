// Faithfulness guard: a citation only counts if its quote really appears in the cited chunk.

export function normalize(s) {
  return String(s ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9%]+/g, ' ')
    .trim();
}

function toId(v) {
  if (typeof v === 'number') return v;
  const m = String(v ?? '').match(/\d+/);
  return m ? Number(m[0]) : NaN;
}

/**
 * @param {Array<{chunk_id:any, quote:string}>} citations  what the model returned
 * @param {Array<{id:number, drug_name:string, section_title:string, set_id:string, chunk_text:string}>} chunks
 * @returns {{verified: Array, rejected: number}}
 */
export function verifyCitations(citations, chunks) {
  const byId = new Map(chunks.map((c) => [Number(c.id), c]));
  const verified = [];
  let rejected = 0;
  const seen = new Set();

  for (const cit of Array.isArray(citations) ? citations : []) {
    const chunk = byId.get(toId(cit?.chunk_id));
    const quote = String(cit?.quote ?? '').trim();
    const nq = normalize(quote);
    if (!chunk || nq.length < 8 || !normalize(chunk.chunk_text).includes(nq)) {
      rejected += 1;
      continue;
    }
    const key = `${chunk.id}|${nq}`;
    if (seen.has(key)) continue;
    seen.add(key);
    verified.push({
      chunk_id: Number(chunk.id),
      drug: chunk.drug_name,
      section_title: chunk.section_title,
      set_id: chunk.set_id,
      quote,
    });
  }
  return { verified, rejected };
}
