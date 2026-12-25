import { DEFAULT_MODEL } from './config.mjs';

const URL = 'https://api.groq.com/openai/v1/chat/completions';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Minimal Groq chat call (OpenAI-compatible API). Returns the message text.
 * Retries on 429/5xx, honouring retry-after.
 */
export async function groqChat({
  apiKey,
  model = DEFAULT_MODEL,
  messages,
  json = false,
  maxTokens = 500,
  temperature = 0,
  timeoutMs = 25000,
  retries = 3,
  maxWaitSec = 20, // longest we will wait on a 429's retry-after
  fetchImpl = fetch,
}) {
  if (!apiKey) throw new Error('GROQ_API_KEY is not set');
  const isReasoning = /gpt-oss/i.test(model);
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetchImpl(URL, {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model,
          messages,
          temperature,
          // Reasoning models (gpt-oss) spend part of the budget on thinking, so give them headroom
          // and keep the thinking short and out of the reply.
          max_completion_tokens: maxTokens + (isReasoning ? 800 : 0),
          ...(isReasoning ? { reasoning_effort: 'low', include_reasoning: false } : {}),
          ...(json ? { response_format: { type: 'json_object' } } : {}),
        }),
        signal: ctrl.signal,
      });
      if (res.ok) {
        const data = await res.json();
        const text = data?.choices?.[0]?.message?.content;
        if (typeof text !== 'string') throw new Error('Groq returned no message content');
        return text;
      }
      const body = await res.text().catch(() => '');
      lastErr = new Error(`Groq ${res.status}: ${body.slice(0, 200)}`);
      if (res.status !== 429 && res.status < 500) throw lastErr; // 4xx other than 429: don't retry
      const ra = Number(res.headers?.get?.('retry-after'));
      if (attempt < retries) await sleep(Number.isFinite(ra) && ra > 0 ? Math.min(ra, maxWaitSec) * 1000 : 1000 * 2 ** attempt);
    } catch (e) {
      lastErr = e;
      if (e?.name !== 'AbortError' && !/Groq 5|Groq 429|fetch failed/.test(String(e?.message))) throw e;
      if (attempt < retries) await sleep(1000 * 2 ** attempt);
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastErr ?? new Error('Groq call failed');
}
