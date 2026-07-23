import { readSSE } from '../sse.js';
import { chunk, chatResponse, newId, textOf } from '../openai-format.js';
import { providerError, safeText } from '../errors.js';

const STOP_MAP = { end_turn: 'stop', max_tokens: 'length', stop_sequence: 'stop', tool_use: 'tool_calls' };

/** OpenAI chat request -> Anthropic /v1/messages body. */
export function toAnthropicRequest(req, model) {
  const system = req.messages
    .filter((m) => m.role === 'system')
    .map((m) => textOf(m.content))
    .join('\n\n');
  const messages = req.messages
    .filter((m) => m.role === 'user' || m.role === 'assistant')
    .map((m) => ({ role: m.role, content: textOf(m.content) }));

  const body = { model, messages, max_tokens: req.max_tokens || 4096, stream: !!req.stream };
  if (system) body.system = system;
  if (req.temperature != null) body.temperature = req.temperature;
  if (req.top_p != null) body.top_p = req.top_p;
  if (req.stop) body.stop_sequences = Array.isArray(req.stop) ? req.stop : [req.stop];
  return body;
}

/** Anthropic message response -> OpenAI chat.completion. */
export function fromAnthropicResponse(json, model) {
  const content = (json.content || [])
    .filter((b) => b.type === 'text')
    .map((b) => b.text)
    .join('');
  const u = json.usage;
  const usage = u
    ? {
        prompt_tokens: u.input_tokens || 0,
        completion_tokens: u.output_tokens || 0,
        total_tokens: (u.input_tokens || 0) + (u.output_tokens || 0),
      }
    : undefined;
  return chatResponse({
    id: newId(),
    model,
    content,
    finishReason: STOP_MAP[json.stop_reason] || 'stop',
    usage,
  });
}

export async function call(p, req, { signal }) {
  const base = (p.baseUrl || 'https://api.anthropic.com').replace(/\/$/, '');
  const model = p.model || req.model;
  const res = await fetch(`${base}/v1/messages`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': p._key || '',
      'anthropic-version': p.anthropicVersion || '2023-06-01',
      ...(p.headers || {}),
    },
    body: JSON.stringify(toAnthropicRequest(req, model)),
    signal,
  });
  if (!res.ok) throw providerError(res, await safeText(res));

  if (req.stream) return { stream: true, model, iterator: streamAnthropic(res.body, model) };
  return { stream: false, response: fromAnthropicResponse(await res.json(), model) };
}

async function* streamAnthropic(body, model) {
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
    if (d.type === 'content_block_delta' && d.delta?.type === 'text_delta') {
      yield chunk({ id, model, delta: { content: d.delta.text } });
    } else if (d.type === 'message_delta' && d.delta?.stop_reason) {
      finish = STOP_MAP[d.delta.stop_reason] || 'stop';
    }
    // ponytail: text-only today; tool_use/thinking blocks are on the roadmap
  }
  yield chunk({ id, model, delta: {}, finishReason: finish });
}
