// Tiny Supabase (PostgREST) client using fetch. No SDK needed.
// Uses the SERVICE ROLE key: server-side only, never import this from a client component.

export function createDb({ url, serviceKey, fetchImpl = fetch }) {
  if (!url || !serviceKey) throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set');
  const base = `${url.replace(/\/$/, '')}/rest/v1`;
  // Legacy service_role keys are JWTs (send as Bearer too). New sb_secret_... keys are not JWTs: apikey header only.
  const baseHeaders = {
    apikey: serviceKey,
    ...(serviceKey.startsWith('sb_') ? {} : { Authorization: `Bearer ${serviceKey}` }),
    'Content-Type': 'application/json',
  };

  async function request(path, { method = 'GET', body, prefer } = {}) {
    const res = await fetchImpl(`${base}${path}`, {
      method,
      headers: { ...baseHeaders, ...(prefer ? { Prefer: prefer } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: 'no-store',
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`Supabase ${method} ${path.split('?')[0]} -> ${res.status}: ${text.slice(0, 300)}`);
    }
    if (res.status === 204) return null;
    const text = await res.text();
    return text ? JSON.parse(text) : null;
  }

  const q = encodeURIComponent;

  return {
    request,

    async searchChunks(drugNames, queryText, perDrug) {
      return request('/rpc/search_label_chunks', {
        method: 'POST',
        body: { p_drugs: drugNames, p_query: queryText, p_per_drug: perDrug },
      });
    },

    // Whole sections of a label, in label order (used for questions that target a section).
    async sectionChunks(drugNames, sectionCodes) {
      const list = (arr) => encodeURIComponent(`in.(${arr.map((x) => `"${x}"`).join(',')})`);
      return request(
        `/label_chunks?select=id,drug_name,set_id,section_code,section_title,chunk_index,chunk_text` +
          `&drug_name=${list(drugNames)}&section_code=${list(sectionCodes)}&order=drug_name,chunk_index&limit=200`,
      );
    },

    async insertQuestion(row) {
      const out = await request('/questions_log', { method: 'POST', body: row, prefer: 'return=representation' });
      return out?.[0]?.id ?? null;
    },
    async patchQuestion(id, patch) {
      return request(`/questions_log?id=eq.${q(id)}`, { method: 'PATCH', body: patch });
    },

    async insertSafety(row) {
      const out = await request('/safety_inbox', { method: 'POST', body: row, prefer: 'return=representation' });
      return out?.[0]?.id ?? null;
    },
    // Reporter fills in details: only while the row is still 'new'.
    async reportSafety(id, patch) {
      return request(`/safety_inbox?id=eq.${q(id)}&status=eq.new`, { method: 'PATCH', body: patch });
    },
    async reviewSafety(id, patch) {
      return request(`/safety_inbox?id=eq.${q(id)}`, { method: 'PATCH', body: patch });
    },
    async listSafety(limit = 200) {
      return request(`/safety_inbox?select=*&order=created_at.desc&limit=${limit}`);
    },

    async latestEvalRun() {
      const rows = await request('/eval_runs?select=*&status=eq.complete&order=created_at.desc&limit=1');
      return rows?.[0] ?? null;
    },
    async listEvalRuns(limit = 30) {
      return request(
        `/eval_runs?select=id,created_at,prompt_version,model,judge_model,n_questions,summary&status=eq.complete&order=created_at.desc&limit=${limit}`,
      );
    },
    async runningEvalRun() {
      const rows = await request('/eval_runs?select=*&status=eq.running&order=created_at.desc&limit=1');
      return rows?.[0] ?? null;
    },
    async getEvalRun(id) {
      const rows = await request(`/eval_runs?id=eq.${q(id)}&select=*`);
      return rows?.[0] ?? null;
    },
    async abandonRunning() {
      return request('/eval_runs?status=eq.running', { method: 'PATCH', body: { status: 'abandoned' } });
    },
    async finishEvalRun(id, summary) {
      return request(`/eval_runs?id=eq.${q(id)}`, { method: 'PATCH', body: { summary, status: 'complete' } });
    },
    async deleteEvalResult(runId, evalId) {
      return request(`/eval_results?run_id=eq.${q(runId)}&eval_id=eq.${q(evalId)}`, { method: 'DELETE' });
    },
    async evalResults(runId) {
      return request(`/eval_results?run_id=eq.${q(runId)}&select=*&order=id.asc`);
    },
    async insertEvalRun(row) {
      const out = await request('/eval_runs', { method: 'POST', body: row, prefer: 'return=representation' });
      return out?.[0]?.id ?? null;
    },
    async insertEvalResults(rows) {
      return request('/eval_results', { method: 'POST', body: rows, prefer: 'return=minimal' });
    },
    async patchEvalRun(id, patch) {
      return request(`/eval_runs?id=eq.${q(id)}`, { method: 'PATCH', body: patch });
    },
    async upsertEvalSet(rows) {
      return request('/eval_set?on_conflict=id', {
        method: 'POST',
        body: rows,
        prefer: 'resolution=merge-duplicates,return=minimal',
      });
    },
  };
}
