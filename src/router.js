import * as openai from './providers/openai.js';
import * as anthropic from './providers/anthropic.js';
import * as gemini from './providers/gemini.js';
import { ProviderError } from './errors.js';

const ADAPTERS = { openai, anthropic, gemini };

/**
 * Picks a provider for each request and walks the configured fallback chain,
 * round-robining API keys and cooling down providers that rate-limit or error.
 */
export class Router {
  constructor(config, log, adapters = ADAPTERS) {
    this.config = config;
    this.log = log;
    this.adapters = adapters;
    this.cooldownUntil = new Map(); // ponytail: in-memory; per-process is fine for a single gateway
    this.keyIndex = new Map();
  }

  chainFor(model) {
    const routes = this.config.routes;
    const route = routes.find((r) => r.match === model) || routes.find((r) => r.match === '*');
    return route ? route.providers : [];
  }

  nextKey(p) {
    if (!p.apiKeys.length) return undefined;
    const i = this.keyIndex.get(p.name) || 0;
    this.keyIndex.set(p.name, (i + 1) % p.apiKeys.length);
    return p.apiKeys[i];
  }

  cooling(name) {
    const until = this.cooldownUntil.get(name);
    return until != null && Date.now() < until;
  }

  cool(p, status) {
    // ponytail: fixed backoff; parse Retry-After for exact timing if it matters
    const ms = p.cooldownMs || 30000;
    this.cooldownUntil.set(p.name, Date.now() + ms);
    this.log.warn(`cooldown ${p.name} for ${Math.round(ms / 1000)}s (status ${status})`);
  }

  async dispatch(req, signal) {
    const chain = this.chainFor(req.model);
    if (!chain.length) throw new ProviderError(`no route for model "${req.model}"`, 400);

    const tried = [];
    let lastErr;
    for (const name of chain) {
      const p = this.config.providersByName.get(name);
      if (this.cooling(name)) {
        tried.push(`${name}:cooldown`);
        continue;
      }
      const provider = { ...p, _key: this.nextKey(p) };
      try {
        this.log.info(`-> ${name} (${p.type}${provider._key ? '' : ', no-key'})`);
        const result = await this.adapters[p.type].call(provider, req, { signal });
        result.provider = name;
        return result;
      } catch (e) {
        lastErr = e;
        tried.push(`${name}:${e.status || 'err'}`);
        // Retry the next provider on transport errors, rate limits, and upstream 5xx.
        if (!e.status || e.status === 429 || e.status >= 500) this.cool(p, e.status);
        this.log.warn(`x ${name}: ${e.message}`);
      }
    }
    throw new ProviderError(`all providers failed [${tried.join(', ')}]`, lastErr?.status || 502);
  }
}
