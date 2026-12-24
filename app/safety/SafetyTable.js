'use client';

import { useState } from 'react';

export default function SafetyTable({ initialRows }) {
  const [rows, setRows] = useState(initialRows);
  const [error, setError] = useState('');

  async function setStatus(id, status) {
    setError('');
    const res = await fetch(`/api/inbox/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    });
    if (!res.ok) {
      setError('Could not update the status.');
      return;
    }
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, status } : r)));
  }

  if (rows.length === 0) return <p className="meta">Nothing flagged yet.</p>;

  return (
    <>
      {error && <div className="error">{error}</div>}
      <table>
        <thead>
          <tr>
            <th>Time</th>
            <th>Drug</th>
            <th>Original message</th>
            <th>Details</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td>{new Date(r.created_at).toLocaleString()}</td>
              <td>{r.drug || '—'}</td>
              <td>{r.original_message}</td>
              <td>
                {r.event_text || '—'}
                {r.onset ? <div className="small">Onset: {r.onset}</div> : null}
              </td>
              <td>
                <button onClick={() => setStatus(r.id, r.status === 'new' ? 'reviewed' : 'new')}>
                  {r.status === 'new' ? 'New · mark reviewed' : 'Reviewed · reopen'}
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
