'use client';

import { useState } from 'react';

const EXAMPLES = [
  'What are the contraindications for metformin?',
  'Can atorvastatin be taken with grapefruit juice?',
  'What is the boxed warning on warfarin?',
  'My patient developed a rash two days after starting amoxicillin',
];

const TYPE_LABEL = {
  answered: 'Answered from label',
  not_covered: 'Not covered by the label',
  out_of_scope: 'Out of scope',
  refused: "Can't advise on this",
};

function AeBanner({ ae }) {
  const [form, setForm] = useState({ drug: ae.drug || '', event_text: ae.summary || '', onset: '' });
  const [state, setState] = useState('idle'); // idle | saving | saved | error

  async function submit(e) {
    e.preventDefault();
    setState('saving');
    try {
      const res = await fetch('/api/report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ inbox_id: ae.inbox_id, ...form }),
      });
      setState(res.ok ? 'saved' : 'error');
    } catch {
      setState('error');
    }
  }

  return (
    <div className="ae" role="alert">
      <strong>Possible adverse event.</strong> This sounds like a side effect someone experienced. I&apos;ve flagged it for the safety team.
      {ae.inbox_id && state !== 'saved' && (
        <form onSubmit={submit}>
          <input placeholder="Drug" value={form.drug} onChange={(e) => setForm({ ...form, drug: e.target.value })} maxLength={80} />
          <input placeholder="What happened" value={form.event_text} onChange={(e) => setForm({ ...form, event_text: e.target.value })} maxLength={500} />
          <input placeholder="When (e.g. 2 days after starting)" value={form.onset} onChange={(e) => setForm({ ...form, onset: e.target.value })} maxLength={120} />
          <button type="submit" disabled={state === 'saving'}>{state === 'saving' ? 'Saving…' : 'Add details to the report'}</button>
          {state === 'error' && <span className="error">Could not save. The original message is already flagged.</span>}
        </form>
      )}
      {state === 'saved' && <div style={{ marginTop: 8 }}>Details added. Thank you.</div>}
    </div>
  );
}

function AnswerCard({ item }) {
  const [vote, setVote] = useState(null);
  const r = item.result;

  async function sendVote(helpful) {
    setVote(helpful);
    if (!r.question_id) return;
    fetch('/api/feedback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question_id: r.question_id, helpful }),
    }).catch(() => {});
  }

  return (
    <div className="card">
      <div className="q">{item.question}</div>
      <span className={`tag ${r.answer_type}`}>{TYPE_LABEL[r.answer_type] ?? r.answer_type}</span>
      <div className="answer">{r.answer}</div>

      {r.citations.length > 0 && (
        <div className="cites">
          {r.citations.map((c, i) => (
            <div className="cite" key={`${c.chunk_id}-${i}`}>
              <b>{c.drug}</b> · {c.section_title}
              <q>“{c.quote}”</q>
            </div>
          ))}
        </div>
      )}

      {r.ae?.flagged && <AeBanner ae={r.ae} />}

      <div className="actions">
        <span>Was this helpful?</span>
        <button onClick={() => sendVote(true)} disabled={vote !== null}>{vote === true ? 'Thanks' : 'Helpful'}</button>
        <button onClick={() => sendVote(false)} disabled={vote !== null}>{vote === false ? 'Noted' : 'Not helpful'}</button>
      </div>
    </div>
  );
}

export default function Home() {
  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [items, setItems] = useState([]);

  async function ask(text) {
    const question = text.trim();
    if (!question || loading) return;
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Something went wrong.');
      setItems((prev) => [{ question, result: data, key: Date.now() }, ...prev]);
      setQ('');
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <h1>Ask the FDA label</h1>
      <div className="note">For healthcare professionals. Answers come from FDA labels only (10 common drugs).</div>

      <div className="ask">
        <textarea
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              ask(q);
            }
          }}
          placeholder="Ask a label question, e.g. contraindications, interactions, adverse reactions…"
          maxLength={600}
          aria-label="Your question"
        />
        <button className="primary" onClick={() => ask(q)} disabled={loading || !q.trim()}>
          {loading ? 'Checking…' : 'Ask'}
        </button>
      </div>
      <div className="chips">
        {EXAMPLES.map((ex) => (
          <button key={ex} className="chip" onClick={() => ask(ex)} disabled={loading}>{ex}</button>
        ))}
      </div>
      {error && <div className="error">{error}</div>}

      {items.map((item) => (
        <AnswerCard key={item.key} item={item} />
      ))}
    </>
  );
}
