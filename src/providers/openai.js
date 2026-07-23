import { readSSE } from '../sse.js';
import { providerError, safeText } from '../errors.js';

/**
 * OpenAI-compatible providers (OpenAI, OpenRouter, Groq, Together, DeepInfra,
 * Ollama, vLLM, ...). Requests and streaming chunks already use the OpenAI
 * schema, so this is a thin passthrough with an optional model override.
 */
export async function call(p, req, { signal }) {
  const base = (p.baseUrl || 'https://api.openai.com/v1').replace(/\/$/, '');
  const model = p.model || req.model;
  const res = await fetch(`${base}/chat/completions`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(p._key ? { authorization: `Bearer ${p._key}` } : {}),
      ...(p.headers || {}),
    },
    body: JSON.stringify({ ...req, model }),
    signal,
  });
  if (!res.ok) throw providerError(res, await safeText(res));

  if (req.stream) return { stream: true, model, iterator: passthrough(res.body) };
  return { stream: false, response: await res.json() };
}

async function* passthrough(body) {
  for await (const ev of readSSE(body)) {
    if (!ev.data || ev.data === '[DONE]') continue;
    try {
      yield JSON.parse(ev.data);
    } catch {
      // ponytail: skip malformed keep-alive/comment lines rather than crash the stream
    }
  }
}
