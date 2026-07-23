import { randomUUID } from 'node:crypto';

export function newId() {
  return 'chatcmpl-' + randomUUID().replace(/-/g, '');
}

export function nowSec() {
  return Math.floor(Date.now() / 1000);
}

/** Build a non-streaming OpenAI chat.completion object. */
export function chatResponse({ id, model, content, finishReason = 'stop', usage }) {
  return {
    id,
    object: 'chat.completion',
    created: nowSec(),
    model,
    choices: [
      { index: 0, message: { role: 'assistant', content }, finish_reason: finishReason },
    ],
    usage: usage || { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
  };
}

/** Build a single OpenAI chat.completion.chunk (streaming). */
export function chunk({ id, model, delta, finishReason = null }) {
  return {
    id,
    object: 'chat.completion.chunk',
    created: nowSec(),
    model,
    choices: [{ index: 0, delta, finish_reason: finishReason }],
  };
}

/** Flatten OpenAI message content (string or content-part array) to plain text. */
export function textOf(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) return content.map((c) => c?.text || '').join('');
  return '';
}
