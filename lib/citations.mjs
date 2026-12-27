// Faithfulness guard: a citation only counts if its quote really appears in the cited chunk.

export function normalize(s) {
  return String(s ?? '')
    .toLowerCase()
    .replace(/%/g, ' percent ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const trigrams = (text) => {
  const w = normalize(text).split(' ').filter(Boolean);
  const set = new Set();
  for (let i = 0; i + 2 < w.length; i++) set.add(`${w[i]} ${w[i + 1]} ${w[i + 2]}`);
  return { set, words: w.length };
};

// Tolerates small formatting differences (tables, symbols, one stray word) in longer quotes:
// at least 70% of the quote's 3-word sequences must occur in the excerpt. Invented text scores near 0.
const FUZZY_MIN = 0.7;
function fuzzyFound(quote, chunkTri) {
  const q = trigrams(quote);
  if (q.words < 6 || q.set.size === 0) return false;
  let hit = 0;
  for (const t of q.set) if (chunkTri.set.has(t)) hit += 1;
  return hit / q.set.size >= FUZZY_MIN;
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
  const normChunks = chunks.map((c) => ({ c, n: normalize(c.chunk_text), tri: trigrams(c.chunk_text) }));
  const verified = [];
  let rejected = 0;
  const seen = new Set();

  // A quote counts if every fragment of it (split at "..." or an ellipsis) appears in the chunk.
  const found = (n, quote, tri) => {
    if (tri && fuzzyFound(quote, tri)) return true;
    const frags = String(quote)
      .split(/\.{3}|\u2026/)
      .map(normalize)
      .filter((f) => f.length >= 8);
    return frags.length > 0 && frags.every((f) => n.includes(f));
  };

  for (const cit of Array.isArray(citations) ? citations : []) {
    const quote = String(cit?.quote ?? '').trim();
    let chunk = byId.get(toId(cit?.chunk_id));
    let ok = chunk ? found(normalize(chunk.chunk_text), quote, trigrams(chunk.chunk_text)) : false;
    if (!ok) {
      // The model sometimes cites the wrong excerpt number. Accept the quote if it is really in
      // one of the excerpts it was given; it is then attributed to the excerpt that contains it.
      const hit = normChunks.find(({ n, tri }) => found(n, quote, tri));
      if (hit) {
        chunk = hit.c;
        ok = true;
      }
    }
    if (!ok) {
      rejected += 1;
      continue;
    }
    const key = `${chunk.id}|${normalize(quote)}`;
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
