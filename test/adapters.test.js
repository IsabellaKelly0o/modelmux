import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toAnthropicRequest, fromAnthropicResponse } from '../src/providers/anthropic.js';
import { toGeminiRequest, fromGeminiResponse } from '../src/providers/gemini.js';

test('openai -> anthropic: system, messages, max_tokens, stop', () => {
  const body = toAnthropicRequest(
    {
      messages: [
        { role: 'system', content: 'be brief' },
        { role: 'user', content: 'hi' },
        { role: 'assistant', content: 'hello' },
      ],
      max_tokens: 100,
      temperature: 0.5,
      stop: 'END',
      stream: true,
    },
    'claude-x',
  );
  assert.equal(body.system, 'be brief');
  assert.deepEqual(body.messages, [
    { role: 'user', content: 'hi' },
    { role: 'assistant', content: 'hello' },
  ]);
  assert.equal(body.max_tokens, 100);
  assert.equal(body.stream, true);
  assert.deepEqual(body.stop_sequences, ['END']);
});

test('anthropic -> openai: text, usage, finish mapping', () => {
  const r = fromAnthropicResponse(
    { content: [{ type: 'text', text: 'hello' }], stop_reason: 'max_tokens', usage: { input_tokens: 3, output_tokens: 2 } },
    'claude-x',
  );
  assert.equal(r.choices[0].message.content, 'hello');
  assert.equal(r.choices[0].finish_reason, 'length');
  assert.equal(r.usage.total_tokens, 5);
});

test('openai -> gemini: role remap + system instruction + config', () => {
  const body = toGeminiRequest({
    messages: [
      { role: 'system', content: 'sys' },
      { role: 'user', content: 'q' },
      { role: 'assistant', content: 'a' },
    ],
    max_tokens: 50,
    temperature: 0.2,
  });
  assert.equal(body.systemInstruction.parts[0].text, 'sys');
  assert.deepEqual(
    body.contents.map((c) => c.role),
    ['user', 'model'],
  );
  assert.equal(body.generationConfig.maxOutputTokens, 50);
  assert.equal(body.generationConfig.temperature, 0.2);
});

test('gemini -> openai: text + usage', () => {
  const r = fromGeminiResponse(
    {
      candidates: [{ content: { parts: [{ text: 'hey' }] }, finishReason: 'STOP' }],
      usageMetadata: { promptTokenCount: 1, candidatesTokenCount: 1, totalTokenCount: 2 },
    },
    'gemini-x',
  );
  assert.equal(r.choices[0].message.content, 'hey');
  assert.equal(r.choices[0].finish_reason, 'stop');
  assert.equal(r.usage.total_tokens, 2);
});

test('array content parts flatten to text', () => {
  const body = toAnthropicRequest(
    { messages: [{ role: 'user', content: [{ type: 'text', text: 'a' }, { type: 'text', text: 'b' }] }] },
    'claude-x',
  );
  assert.equal(body.messages[0].content, 'ab');
});
