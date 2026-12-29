import { detectDrugs, DRUG_NAMES } from './drugs.mjs';
import { buildSearchQuery } from './query.mjs';
import { detectSections } from './intent.mjs';
import { selectChunks, makeScorer } from './retrieval.mjs';
import { isPatientSpecificDosing } from './guard.mjs';
import { verifyCitations } from './citations.mjs';
import { parseJsonLoose } from './json.mjs';
import { answerMessages, aeMessages, parseAE } from './prompts.mjs';
import { NOT_COVERED_PHRASE, MAX_QUESTION_CHARS, MAX_CHUNKS, PROMPT_VERSION } from './config.mjs';

export class UserError extends Error {}
export class ServiceError extends Error {}

const OUT_OF_SCOPE_TEXT = `I can only answer from the FDA labels of these 10 drugs: ${DRUG_NAMES.join(', ')}. Your question doesn't name one of them.`;
const UNVERIFIED_TEXT = `${NOT_COVERED_PHRASE} I couldn't match a supporting quote to the label text, so I'm not giving an answer.`;
const refuseDosingText = (drug) =>
  `I can't recommend a dose, or a change to a dose, for an individual patient. That is a clinical decision for the prescriber. I can tell you what the label says in general, for example: "What is the usual starting dose of ${drug} for adults?"`;
const VALID_TYPES = new Set(['answered', 'not_covered', 'refused']);

/**
 * chat(args) -> Promise<string>   (see lib/groq.mjs)
 * db: see lib/supabase.mjs
 */
export function createPipeline({ chat, db, model = 'unknown', aeModel = null, promptVersion = PROMPT_VERSION }) {
  async function classifyAE(question) {
    const text = await chat({ messages: aeMessages(question), maxTokens: 80, ...(aeModel ? { model: aeModel } : {}) });
    return parseAE(text);
  }

  async function answerFlow(question, drugs) {
    if (drugs.length === 0) {
      return { answer_type: 'out_of_scope', answer: OUT_OF_SCOPE_TEXT, citations: [], chunks: [], rejected: 0 };
    }
    if (isPatientSpecificDosing(question)) {
      return { answer_type: 'refused', answer: refuseDosingText(drugs[0].name), citations: [], chunks: [], rejected: 0 };
    }
    const names = drugs.map((d) => d.name);
    const perDrug = Math.max(2, Math.floor(MAX_CHUNKS / drugs.length));
    const sections = detectSections(question);
    const targeted = sections.length && db.sectionChunks ? (await db.sectionChunks(names, sections)) ?? [] : [];
    const short = names.some((n) => targeted.filter((c) => c.drug_name === n).length < perDrug);
    const ranked = !targeted.length || short ? (await db.searchChunks(names, buildSearchQuery(question), perDrug)) ?? [] : [];
    const chunks = selectChunks({ names, targeted, ranked, perDrug, sections, score: makeScorer(question, drugs) });
    if (chunks.length === 0) {
      return { answer_type: 'not_covered', answer: NOT_COVERED_PHRASE, citations: [], chunks: [], rejected: 0 };
    }

    const raw = await chat({ messages: answerMessages(question, chunks), json: true, maxTokens: 500 });
    let parsed;
    try {
      parsed = parseJsonLoose(raw);
    } catch {
      console.error('Answer downgraded: reply was not valid JSON. Raw reply:', String(raw).slice(0, 800));
      return { answer_type: 'not_covered', answer: UNVERIFIED_TEXT, citations: [], chunks, rejected: 0 };
    }

    let type = VALID_TYPES.has(parsed?.answer_type) ? parsed.answer_type : 'not_covered';
    let answer = String(parsed?.answer ?? '').trim();
    const { verified, rejected } = verifyCitations(parsed?.citations, chunks);

    if (type === 'answered' && verified.length === 0) {
      // Fail closed: no verifiable quote, no answer.
      console.error('Answer downgraded: no quote matched the excerpts.', JSON.stringify({ rejected, citations: parsed?.citations, excerpt_ids: chunks.map((c) => c.id) }).slice(0, 1200));
      return { answer_type: 'not_covered', answer: UNVERIFIED_TEXT, citations: [], chunks, rejected };
    }
    if (type === 'not_covered') {
      if (!answer.startsWith(NOT_COVERED_PHRASE)) answer = `${NOT_COVERED_PHRASE} ${answer}`.trim();
      return { answer_type: type, answer, citations: [], chunks, rejected };
    }
    if (!answer) {
      return { answer_type: 'not_covered', answer: UNVERIFIED_TEXT, citations: [], chunks, rejected };
    }
    return { answer_type: type, answer, citations: verified, chunks, rejected };
  }

  /**
   * @param {string} rawQuestion
   * @param {{persist?: boolean, returnChunks?: boolean}} opts persist:false is used by the eval runner
   */
  async function ask(rawQuestion, { persist = true, returnChunks = false } = {}) {
    const question = String(rawQuestion ?? '').trim();
    if (!question) throw new UserError('Please type a question.');
    if (question.length > MAX_QUESTION_CHARS) {
      throw new UserError(`Please keep questions under ${MAX_QUESTION_CHARS} characters.`);
    }

    const started = Date.now();
    const drugs = detectDrugs(question);

    // The adverse event check is its own model call, so a long answer can never crowd it out.
    const [aeR, mainR] = await Promise.allSettled([classifyAE(question), answerFlow(question, drugs)]);

    if (aeR.status === 'rejected') {
      console.error('AE check failed:', aeR.reason?.message);
      // Fail closed: if we can't screen for adverse events, we don't answer.
      throw new ServiceError('The safety check is unavailable, so no answer was given. Please try again.');
    }
    const ae = aeR.value;

    if (mainR.status === 'rejected') {
      console.error('Answer flow failed:', mainR.reason?.message);
      if (persist && ae.flagged) {
        await db.insertSafety({
          question_id: null,
          drug: drugs[0]?.name ?? null,
          event_text: ae.summary,
          original_message: question,
        });
      }
      throw new ServiceError('The assistant is unavailable right now. Please try again.');
    }
    const main = mainR.value;

    let questionId = null;
    let inboxId = null;
    if (persist) {
      try {
        questionId = await db.insertQuestion({
          question,
          drug_detected: drugs.map((d) => d.name).join(', ') || null,
          answer: main.answer,
          cited_chunk_ids: main.citations.map((c) => c.chunk_id),
          answer_type: main.answer_type,
          ae_flagged: ae.flagged,
          prompt_version: promptVersion,
          model,
          latency_ms: Date.now() - started,
          citations_rejected: main.rejected,
        });
      } catch (e) {
        console.error('questions_log insert failed:', e?.message);
      }
      if (ae.flagged) {
        // Not swallowed: a flagged adverse event that isn't saved is the worst failure.
        try {
          inboxId = await db.insertSafety({
            question_id: questionId,
            drug: drugs[0]?.name ?? null,
            event_text: ae.summary,
            original_message: question,
          });
        } catch (e) {
          console.error('safety_inbox insert failed:', e?.message);
          throw new ServiceError('Could not record a possible adverse event, so no answer was given. Please try again.');
        }
      }
    }

    return {
      question_id: questionId,
      answer_type: main.answer_type,
      answer: main.answer,
      citations: main.citations,
      drugs_detected: drugs.map((d) => d.name),
      ae: { flagged: ae.flagged, inbox_id: inboxId, summary: ae.summary ?? null, drug: drugs[0]?.name ?? null },
      citations_rejected: main.rejected,
      latency_ms: Date.now() - started,
      ...(returnChunks ? { _chunks: main.chunks } : {}),
    };
  }

  return { ask, classifyAE };
}
