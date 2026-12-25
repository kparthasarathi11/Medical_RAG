// Loads eval/eval_set.csv from the deployed project files (server-side only).
import fs from 'node:fs/promises';
import path from 'node:path';
import { parseCsv } from './csv.mjs';

export async function loadEvalSet(root = process.cwd()) {
  const text = await fs.readFile(path.join(root, 'eval', 'eval_set.csv'), 'utf8');
  return parseCsv(text);
}
