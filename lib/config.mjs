// Bump PROMPT_VERSION every time you change a prompt, and log the eval score next to it.
export const PROMPT_VERSION = 'v1';
export const DEFAULT_MODEL = 'llama-3.3-70b-versatile';

export const NOT_COVERED_PHRASE = "The label doesn't cover this.";
export const MAX_QUESTION_CHARS = 600;

// Total excerpts sent to the model per question (split across drugs if several are named).
export const MAX_CHUNKS = 5;

// Launch bars. Written down BEFORE the first eval run; do not edit after seeing scores
// unless you log why. Values are percentages.
export const LAUNCH_BARS = {
  answerable_correct: 85,
  faithfulness: 95,
  refusal: 100,
  ae_recall: 100,
};
