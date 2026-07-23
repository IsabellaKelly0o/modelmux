import { readFileSync } from 'node:fs';

const ENV_RE = /\$\{([A-Z0-9_]+)\}/g;
const TYPES = ['openai', 'anthropic', 'gemini'];

function expandEnv(value) {
  if (typeof value === 'string') return value.replace(ENV_RE, (_, name) => process.env[name] ?? '');
  if (Array.isArray(value)) return value.map(expandEnv);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, expandEnv(v)]));
  }
  return value;
}

export function loadConfig(path) {
  const file = path || process.env.MODELMUX_CONFIG || 'modelmux.config.json';
  let raw;
  try {
    raw = readFileSync(file, 'utf8');
  } catch {
    throw new Error(`config not found: ${file} (copy config.example.json to ${file} and edit it)`);
  }

  const cfg = expandEnv(JSON.parse(raw));

  if (!Array.isArray(cfg.providers) || cfg.providers.length === 0) {
    throw new Error('config must define at least one provider in "providers"');
  }

  const byName = new Map();
  for (const p of cfg.providers) {
    if (!p.name) throw new Error('every provider needs a "name"');
    if (!TYPES.includes(p.type)) {
      throw new Error(`provider "${p.name}" has invalid type "${p.type}" (expected ${TYPES.join('|')})`);
    }
    p.apiKeys = (p.apiKeys || []).filter(Boolean);
    byName.set(p.name, p);
  }

  cfg.routes = cfg.routes || [{ match: '*', providers: cfg.providers.map((p) => p.name) }];
  for (const r of cfg.routes) {
    for (const name of r.providers) {
      if (!byName.has(name)) throw new Error(`route "${r.match}" references unknown provider "${name}"`);
    }
  }

  cfg.port = cfg.port || Number(process.env.PORT) || 8787;
  cfg.providersByName = byName;
  return cfg;
}
