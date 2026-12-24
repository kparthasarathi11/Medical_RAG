import { getDb } from '../../lib/server.mjs';
import SafetyTable from './SafetyTable';

export const dynamic = 'force-dynamic';

export default async function SafetyPage() {
  let rows = [];
  let error = '';
  try {
    rows = (await getDb().listSafety()) ?? [];
  } catch (e) {
    error = 'Could not load the inbox. Check the Supabase environment variables.';
    console.error('safety page failed:', e?.message);
  }
  return (
    <>
      <h1>Safety inbox</h1>
      <p className="meta">Messages the adverse event check flagged. A pharmacovigilance reviewer would work through this list.</p>
      {error ? <div className="error">{error}</div> : <SafetyTable initialRows={rows} />}
    </>
  );
}
