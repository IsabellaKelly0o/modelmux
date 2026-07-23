import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Router } from '../src/router.js';
import { ProviderError } from '../src/errors.js';

const silent = { info() {}, warn() {}, error() {} };

function cfg(providers, routes) {
  return { providers, routes, providersByName: new Map(providers.map((p) => [p.name, p])) };
}

test('falls back to the next provider when the first errors', async () => {
  const calls = [];
  const adapters = {
    openai: {
      call: async (p) => {
        calls.push(p.name);
        if (p.name === 'a') throw new ProviderError('boom', 500);
        return { stream: false, response: { ok: true } };
      },
    },
  };
  const config = cfg(
    [
      { name: 'a', type: 'openai', apiKeys: ['k'] },
      { name: 'b', type: 'openai', apiKeys: ['k'] },
    ],
    [{ match: '*', providers: ['a', 'b'] }],
  );
  const res = await new Router(config, silent, adapters).dispatch({ model: 'x', messages: [] });
  assert.equal(res.provider, 'b');
  assert.deepEqual(calls, ['a', 'b']);
});

test('skips a provider that is in cooldown after a 429', async () => {
  const adapters = {
    openai: {
      call: async (p) => {
        if (p.name === 'a') throw new ProviderError('rate limited', 429);
        return { stream: false, response: { ok: true } };
      },
    },
  };
  const config = cfg(
    [
      { name: 'a', type: 'openai', apiKeys: ['k'], cooldownMs: 60000 },
      { name: 'b', type: 'openai', apiKeys: ['k'] },
    ],
    [{ match: '*', providers: ['a', 'b'] }],
  );
  const router = new Router(config, silent, adapters);
  await router.dispatch({ model: 'x', messages: [] }); // trips cooldown on 'a'

  const seen = [];
  adapters.openai.call = async (p) => {
    seen.push(p.name);
    return { stream: false, response: {} };
  };
  await router.dispatch({ model: 'x', messages: [] });
  assert.deepEqual(seen, ['b']); // 'a' skipped while cooling down
});

test('round-robins across a provider api keys', async () => {
  const used = [];
  const adapters = {
    openai: {
      call: async (p) => {
        used.push(p._key);
        return { stream: false, response: {} };
      },
    },
  };
  const config = cfg([{ name: 'a', type: 'openai', apiKeys: ['k1', 'k2'] }], [{ match: '*', providers: ['a'] }]);
  const router = new Router(config, silent, adapters);
  await router.dispatch({ model: 'x', messages: [] });
  await router.dispatch({ model: 'x', messages: [] });
  await router.dispatch({ model: 'x', messages: [] });
  assert.deepEqual(used, ['k1', 'k2', 'k1']);
});

test('rejects when every provider in the chain fails', async () => {
  const adapters = {
    openai: {
      call: async () => {
        throw new ProviderError('down', 503);
      },
    },
  };
  const config = cfg([{ name: 'a', type: 'openai', apiKeys: ['k'] }], [{ match: '*', providers: ['a'] }]);
  await assert.rejects(
    () => new Router(config, silent, adapters).dispatch({ model: 'x', messages: [] }),
    /all providers failed/,
  );
});

test('exact model route wins over the wildcard', async () => {
  const adapters = { openai: { call: async (p) => ({ stream: false, response: { who: p.name } }) } };
  const config = cfg(
    [
      { name: 'fast', type: 'openai', apiKeys: ['k'] },
      { name: 'default', type: 'openai', apiKeys: ['k'] },
    ],
    [
      { match: 'gpt-fast', providers: ['fast'] },
      { match: '*', providers: ['default'] },
    ],
  );
  const res = await new Router(config, silent, adapters).dispatch({ model: 'gpt-fast', messages: [] });
  assert.equal(res.provider, 'fast');
});
