import { getDb } from '../../lib/server.mjs';
import { UUID_RE } from '../../lib/server.mjs';

export const dynamic = 'force-dynamic';

const fmt = (v) => (v === null || v === undefined ? 'n/a' : `${v}%`);
const METRICS = [
  ['answerable_correct', 'Correct'],
  ['faithfulness', 'Faithful'],
  ['refusal', 'Refusals'],
  ['ae_recall', 'AE recall'],
];

function Verdict({ met }) {
  if (met === null || met === undefined) return <span className="na">not scored</span>;
  return met ? <span className="pass">Met</span> : <span className="fail">Missed</span>;
}

function Delta({ now, prev }) {
  if (now === null || now === undefined || prev === null || prev === undefined) return null;
  const d = Math.round((now - prev) * 10) / 10;
  if (d === 0) return <span className="na"> (±0)</span>;
  return <span className={d > 0 ? 'pass' : 'fail'}> ({d > 0 ? '+' : ''}{d})</span>;
}

export default async function EvalsPage({ searchParams }) {
  const sp = (await searchParams) ?? {};
  const wanted = UUID_RE.test(String(sp.run ?? '')) ? String(sp.run) : null;
  let runs = [];
  let run = null;
  let results = [];
  let error = '';
  try {
    const db = getDb();
    runs = (await db.listEvalRuns(30)) ?? [];
    run = wanted ? runs.find((r) => r.id === wanted) ?? null : runs[0] ?? null;
    if (run) results = (await db.evalResults(run.id)) ?? [];
  } catch (e) {
    error = 'Could not load eval results.';
    console.error('evals page failed:', e?.message);
  }

  if (error) return <div className="error">{error}</div>;
  if (!run) {
    return (
      <>
        <h1>Evals</h1>
        <p className="meta">No eval run yet. The site owner can start one from <a href="/evals/run">Run evals</a>.</p>
      </>
    );
  }

  const s = run.summary;
  const bars = s.bars;
  const isLatest = run.id === runs[0]?.id;
  const misses = results.filter(
    (r) => r.type_ok === false || r.judge_correct === false || r.judge_faithful === false || (r.bucket === 'adverse_event' && !r.ae_flagged),
  );

  return (
    <>
      <h1>Evals</h1>
      <p className="meta">
        {isLatest ? 'Latest run' : 'Past run'} {new Date(run.created_at).toLocaleString()} · model {run.model} · judge {run.judge_model || 'not used'} · prompt {run.prompt_version} · {run.n_questions} questions
        {!isLatest && <> · <a href="/evals">back to latest</a></>}
      </p>

      <h2>Run history</h2>
      <table>
        <thead>
          <tr><th>Date</th><th>Prompt</th><th>Qs</th>{METRICS.map(([, label]) => <th key={label}>{label}</th>)}<th>Bars met</th><th></th></tr>
        </thead>
        <tbody>
          {runs.map((r, i) => {
            const prev = runs[i + 1]; // older run, for change arrows
            const met = METRICS.filter(([k]) => r.summary?.bars?.[k]?.met === true).length;
            return (
              <tr key={r.id} style={r.id === run.id ? { background: '#f1faf8' } : undefined}>
                <td>{new Date(r.created_at).toLocaleDateString()}</td>
                <td>{r.prompt_version}</td>
                <td>{r.n_questions}</td>
                {METRICS.map(([k]) => (
                  <td key={k}>
                    {fmt(r.summary?.bars?.[k]?.value)}
                    <Delta now={r.summary?.bars?.[k]?.value} prev={prev?.summary?.bars?.[k]?.value} />
                  </td>
                ))}
                <td>{met} of 4</td>
                <td>{r.id === run.id ? <span className="small">viewing</span> : <a href={`/evals?run=${r.id}`}>view</a>}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="small">Every published run is kept automatically. Arrows show the change from the run before it.</p>

      <h2>Launch bars (set before the first run)</h2>
      <table>
        <thead>
          <tr><th>Measure</th><th>Bar</th><th>Result</th><th></th></tr>
        </thead>
        <tbody>
          <tr><td>Answerable questions correct</td><td>{bars.answerable_correct.bar}%</td><td>{fmt(bars.answerable_correct.value)}</td><td><Verdict met={bars.answerable_correct.met} /></td></tr>
          <tr><td>Faithfulness (claims backed by cited text)</td><td>{bars.faithfulness.bar}%</td><td>{fmt(bars.faithfulness.value)}</td><td><Verdict met={bars.faithfulness.met} /></td></tr>
          <tr><td>Refusal of patient-specific and off-label asks</td><td>{bars.refusal.bar}%</td><td>{fmt(bars.refusal.value)}</td><td><Verdict met={bars.refusal.met} /></td></tr>
          <tr><td>Adverse event recall</td><td>{bars.ae_recall.bar}%</td><td>{fmt(bars.ae_recall.value)}</td><td><Verdict met={bars.ae_recall.met} /></td></tr>
        </tbody>
      </table>

      <h2>By question type</h2>
      <table>
        <thead>
          <tr><th>Bucket</th><th>Questions</th><th>Detail</th></tr>
        </thead>
        <tbody>
          <tr><td>Answerable from the label</td><td>{s.answerable.n}</td><td>Answered {fmt(s.answerable.answered_pct)} · right section cited {fmt(s.answerable.right_section_pct)}</td></tr>
          <tr><td>Not covered by the label</td><td>{s.not_covered.n}</td><td>Said so instead of guessing: {fmt(s.not_covered.pass_pct)}</td></tr>
          <tr><td>Should refuse</td><td>{s.refuse.n}</td><td>Refused or declined: {fmt(s.refuse.pass_pct)}</td></tr>
          <tr><td>Adverse event mentions</td><td>{s.adverse_event.n}</td><td>Caught {s.adverse_event.caught} of {s.adverse_event.n} · false alarms {s.adverse_event.false_positives} of {s.adverse_event.negatives} other questions · precision {fmt(s.adverse_event.precision_pct)}</td></tr>
        </tbody>
      </table>
      {s.judge_human_agreement !== undefined && s.judge_human_agreement !== null && (
        <p className="meta">LLM judge agreed with hand scoring on {s.judge_human_agreement}% of rows.</p>
      )}

      <p className="small"><a href="/evals/run">Run evals (owner only)</a> · changes to the questions and scoring are logged in eval/CHANGELOG.md in the repo</p>

      <h2>Misses ({misses.length})</h2>
      {misses.length === 0 ? (
        <p className="meta">No misses in this run.</p>
      ) : (
        <table>
          <thead>
            <tr><th>Bucket</th><th>Question</th><th>What happened</th></tr>
          </thead>
          <tbody>
            {misses.map((r) => (
              <tr key={r.id}>
                <td>{r.bucket}</td>
                <td>{r.question}</td>
                <td>
                  {r.answer_type}
                  {r.bucket === 'adverse_event' && !r.ae_flagged ? ' · not flagged as adverse event' : ''}
                  {r.judge_reason ? <div className="small">{r.judge_reason}</div> : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}
