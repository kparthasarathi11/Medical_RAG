'use client';

import { useRef, useState } from 'react';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const GAP_MS = 5000; // pause between questions to stay under Groq's per-minute limits

async function post(url, body) {
  try {
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    let data = null;
    try { data = await res.json(); } catch { /* html error page from a timeout */ }
    return { ok: res.ok, status: res.status, data };
  } catch (e) {
    return { ok: false, status: 0, data: { error: String(e.message) } };
  }
}

function statusOf(r) {
  if (!r) return { label: 'waiting', cls: 'na' };
  if (r.answer_type === 'error') return { label: 'error', cls: 'fail' };
  return r.type_ok ? { label: 'ok', cls: 'pass' } : { label: 'miss', cls: 'fail' };
}

export default function EvalRunner({ questions, running, initialResults }) {
  const [runId, setRunId] = useState(running?.id ?? null);
  const [n, setN] = useState(running?.n_questions ?? questions.length);
  const [limit, setLimit] = useState('');
  const [results, setResults] = useState(() => Object.fromEntries((initialResults ?? []).map((r) => [r.eval_id, r])));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const resultsRef = useRef(results);
  const pauseRef = useRef(false);

  const ids = questions.slice(0, n).map((q) => q.id);
  const doneCount = ids.filter((id) => results[id] && results[id].answer_type !== 'error').length;
  const errorCount = ids.filter((id) => results[id]?.answer_type === 'error').length;

  function save(id, r) {
    resultsRef.current = { ...resultsRef.current, [id]: r };
    setResults(resultsRef.current);
  }

  async function loop(rid, list) {
    setBusy(true);
    pauseRef.current = false;
    for (const id of list) {
      if (pauseRef.current) { setMsg('Paused. Press Continue to carry on.'); break; }
      const have = resultsRef.current[id];
      if (have && have.answer_type !== 'error') continue;
      setMsg(`Running ${id}…`);
      const out = await post('/api/evals/question', { run_id: rid, eval_id: id });
      if (out.ok) save(id, out.data);
      else save(id, { eval_id: id, answer_type: 'error', error: out.data?.error || `HTTP ${out.status}` });
      await sleep(GAP_MS);
    }
    if (!pauseRef.current) setMsg('Pass finished. Retry any errors, then publish.');
    setBusy(false);
  }

  async function start() {
    setMsg('Starting…');
    const out = await post('/api/evals/start', { limit: limit ? Number(limit) : undefined });
    if (!out.ok) { setMsg(out.data?.error || 'Could not start.'); return; }
    resultsRef.current = {};
    setResults({});
    setRunId(out.data.run_id);
    setN(out.data.ids.length);
    await loop(out.data.run_id, out.data.ids);
  }

  async function finish(force = false) {
    setMsg('Publishing…');
    const out = await post('/api/evals/finish', { run_id: runId, force });
    if (out.ok) {
      window.location.href = '/evals';
      return;
    }
    setMsg(out.data?.reason || out.data?.error || 'Could not publish.');
  }

  return (
    <>
      <div className="card">
        {!runId && (
          <>
            <p style={{ marginTop: 0 }}>Runs the {questions.length} questions in <code>eval/eval_set.csv</code> against the live app and publishes the result on <a href="/evals">/evals</a>. Each question uses about 3 Groq calls.</p>
            <label className="small">Only run the first N questions (blank = all)&nbsp;
              <input value={limit} onChange={(e) => setLimit(e.target.value.replace(/\D/g, ''))} style={{ width: 60 }} />
            </label>
            <div style={{ marginTop: 12 }}>
              <button className="primary" style={{ padding: '8px 18px' }} onClick={start} disabled={busy}>Start new run</button>
            </div>
          </>
        )}
        {runId && (
          <>
            <div><b>{doneCount}</b> of {ids.length} done · <span className={errorCount ? 'fail' : 'na'}>{errorCount} errors</span></div>
            <div className="actions">
              {busy ? (
                <button onClick={() => { pauseRef.current = true; }}>Pause</button>
              ) : (
                <button onClick={() => loop(runId, ids)}>{doneCount + errorCount === 0 ? 'Start' : errorCount ? 'Retry errors and continue' : 'Continue'}</button>
              )}
              <button onClick={() => finish(false)} disabled={busy || doneCount < ids.length}>Publish to /evals</button>
              {!busy && errorCount > 0 && <button onClick={() => finish(true)}>Publish anyway</button>}
              {!busy && <button onClick={() => { if (confirm('Discard this run and start a new one?')) { setRunId(null); setResults({}); resultsRef.current = {}; setMsg(''); } }}>New run</button>}
            </div>
          </>
        )}
        {msg && <div className="small" style={{ marginTop: 8 }}>{msg}</div>}
      </div>

      {runId && (
        <table style={{ marginTop: 16 }}>
          <thead><tr><th>ID</th><th>Bucket</th><th>Question</th><th>Result</th></tr></thead>
          <tbody>
            {questions.slice(0, n).map((q) => {
              const r = results[q.id];
              const st = statusOf(r);
              return (
                <tr key={q.id}>
                  <td>{q.id}</td>
                  <td>{q.bucket}</td>
                  <td>{q.question}</td>
                  <td>
                    <span className={st.cls}>{st.label}</span>
                    {r && r.answer_type !== 'error' && <span className="small"> · {r.answer_type}{r.judge_correct === false ? ' · judge: wrong' : ''}{r.judge_faithful === false ? ' · unfaithful' : ''}</span>}
                    {r?.error && <div className="small">{String(r.error).slice(0, 140)}</div>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </>
  );
}
