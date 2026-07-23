import { readSSE } from '../sse.js';
import { chunk, chatResponse, newId, textOf } from '../openai-format.js';
import { providerError, safeText } from '../errors.js';

const FINISH_MAP = { STOP: 'stop', MAX_TOKENS: 'length', SAFETY: 'content_filter', RECITATION: 'content_filter' };

/** OpenAI chat request -> Gemini generateContent body. */
export function toGeminiRequest(req) {
  const contents = req.messages
    .filter((m) => m.role === 'user' || m.role === 'assistant')
    .map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: textOf(m.content) }] }));
  const sys = req.messages
    .filter((m) => m.role === 'system')
    .map((m) => textOf(m.content))
    .join('\n\n');

  const body = { contents };
  if (sys) body.systemInstruction = { parts: [{ text: sys }] };

  const gen = {};
  if (req.temperature != null) gen.temperature = req.temperature;
  if (req.max_tokens != null) gen.maxOutputTokens = req.max_tokens;
  if (req.top_p != null) gen.topP = req.top_p;
  if (req.stop) gen.stopSequences = Array.isArray(req.stop) ? req.stop : [req.stop];
  if (Object.keys(gen).length) body.generationConfig = gen;
  return body;
}

/** Gemini generateContent response -> OpenAI chat.completion. */
export function fromGeminiResponse(json, model) {
  const cand = json.candidates?.[0];
  const content = (cand?.content?.parts || []).map((p) => p.text || '').join('');
  const u = json.usageMetadata;
  const usage = u
    ? {
        prompt_tokens: u.promptTokenCount || 0,
        completion_tokens: u.candidatesTokenCount || 0,
        total_tokens: u.totalTokenCount || 0,
      }
    : undefined;
  return chatResponse({
    id: newId(),
    model,
    content,
    finishReason: FINISH_MAP[cand?.finishReason] || 'stop',
    usage,
  });
}

export async function call(p, req, { signal }) {
  const base = (p.baseUrl || 'https://generativelanguage.googleapis.com').replace(/\/$/, '');
  const model = p.model || req.model;
  const method = req.stream ? 'streamGenerateContent' : 'generateContent';
  const query = (req.stream ? '?alt=sse&key=' : '?key=') + encodeURIComponent(p._key || '');
  const res = await fetch(`${base}/v1beta/models/${model}:${method}${query}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(p.headers || {}) },
    body: JSON.stringify(toGeminiRequest(req)),
    signal,
  });
  if (!res.ok) throw providerError(res, await safeText(res));

  if (req.stream) return { stream: true, model, iterator: streamGemini(res.body, model) };
  return { stream: false, response: fromGeminiResponse(await res.json(), model) };
}

async function* streamGemini(body, model) {
  const id = newId();
  yield chunk({ id, model, delta: { role: 'assistant' } });
  let finish = 'stop';
  for await (const ev of readSSE(body)) {
    if (!ev.data) continue;
    let d;
    try {
      d = JSON.parse(ev.data);
    } catch {
      continue;
    }
    const cand = d.candidates?.[0];
    const text = (cand?.content?.parts || []).map((p) => p.text || '').join('');
    if (text) yield chunk({ id, model, delta: { content: text } });
    if (cand?.finishReason) finish = FINISH_MAP[cand.finishReason] || 'stop';
  }
  yield chunk({ id, model, delta: {}, finishReason: finish });
}
