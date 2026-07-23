<div align="center">

# ModelMux

### One OpenAI-compatible endpoint in front of every LLM provider.

Automatic fallback · multi-key load balancing · live streaming translation across **OpenAI**, **Anthropic**, and **Gemini** formats.

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Node](https://img.shields.io/badge/node-%E2%89%A518-brightgreen.svg)](https://nodejs.org)
![Dependencies](https://img.shields.io/badge/dependencies-0-brightgreen.svg)
![Build](https://img.shields.io/badge/tests-passing-brightgreen.svg)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-orange.svg)](#contributing)

</div>

---

ModelMux is a tiny, zero-dependency gateway that speaks the **OpenAI Chat Completions API** and routes each request to whichever backend you configure — falling back automatically when one is rate-limited or down. Point any OpenAI-compatible client (Claude Code, Cursor, Cline, Continue, your own scripts) at `http://localhost:8787/v1` and stop hard-coding a single provider.

```
                  ┌──────────────────────────────────────────────┐
  OpenAI-shaped   │                  ModelMux                     │
  request         │                                              │
 ───────────────► │  auth ─► route match ─► fallback chain        │
  /v1/chat/...    │                    │                          │
                  │        ┌───────────┼───────────┐              │
                  │        ▼           ▼           ▼              │
                  │   openai-compat  anthropic    gemini          │  ◄── translated
                  │   (passthrough)  (translate)  (translate)     │      per provider
                  └────────┼───────────┼───────────┼──────────────┘
                           ▼           ▼           ▼
                     Groq/OpenRouter  Claude    Gemini
                     /Together/...   messages   generateContent
```

## Why

- **One endpoint, many backends.** Your app talks OpenAI; ModelMux handles the rest.
- **Never get stuck on one rate limit.** Define an ordered chain — free tier first, paid as backup — and requests cascade automatically on `429`/`5xx`/network errors.
- **Real streaming, everywhere.** Anthropic SSE events and Gemini `streamGenerateContent` chunks are translated live into OpenAI `chat.completion.chunk` deltas, token by token.
- **No SDK lock-in, no dependencies.** Pure Node — nothing to `npm install`, nothing to audit. Runs anywhere Node ≥18 runs.

## Quickstart

```bash
git clone https://github.com/IsabellaKelly0o/modelmux
cd modelmux
cp config.example.json modelmux.config.json   # then edit it
export GROQ_API_KEY=...        # only the keys you actually use
node src/index.js              # -> http://localhost:8787/v1
```

Use it like OpenAI:

```bash
curl http://localhost:8787/v1/chat/completions \
  -H "content-type: application/json" \
  -d '{"model":"auto","messages":[{"role":"user","content":"say hi"}],"stream":true}'
```

Or from any coding tool that accepts a custom base URL:

```bash
export OPENAI_BASE_URL=http://localhost:8787/v1
export OPENAI_API_KEY=$MODELMUX_KEY   # only if you set a gateway apiKey
```

## Features

| | |
|---|---|
| **OpenAI-compatible API** | `/v1/chat/completions`, `/v1/models`, `/health` — drop-in for existing clients |
| **Automatic fallback** | Ordered provider chains; cascade on rate-limit, 5xx, or connection failure |
| **Multi-key load balancing** | Round-robin across several API keys per provider to stretch free tiers |
| **Cooldowns** | A provider that rate-limits is benched for a window, then re-tried automatically |
| **Format translation** | OpenAI ⇄ Anthropic Messages, OpenAI ⇄ Gemini — requests *and* streaming responses |
| **Streaming** | SSE deltas relayed live for every provider type |
| **Per-model routing** | Route `gpt-fast` one way and `*` another with a simple match list |
| **Gateway auth** | Optional bearer key so only your clients can use the proxy |
| **Zero dependencies** | Nothing but the Node standard library |

## How routing works

A **route** maps an incoming model name to an ordered list of **providers**. The first provider that isn't cooling down gets the request; if it fails, ModelMux moves to the next. An exact model match wins over the `*` wildcard.

```json
{
  "routes": [
    { "match": "gpt-fast", "providers": ["groq"] },
    { "match": "*",        "providers": ["groq", "openrouter", "gemini", "anthropic"] }
  ]
}
```

Each provider declares its type — `openai` (any OpenAI-compatible endpoint), `anthropic`, or `gemini` — plus a base URL, one or more API keys, and an optional upstream model override:

```json
{
  "name": "openrouter",
  "type": "openai",
  "baseUrl": "https://openrouter.ai/api/v1",
  "apiKeys": ["${OPENROUTER_API_KEY}", "${OPENROUTER_API_KEY_2}"],
  "model": "meta-llama/llama-3.3-70b-instruct",
  "cooldownMs": 30000
}
```

`${ENV_VAR}` placeholders are expanded from the environment, so no keys ever live in the file. The real `modelmux.config.json` is git-ignored by default.

## Supported providers

Because the `openai` adapter is a faithful passthrough, **any OpenAI-compatible endpoint works out of the box** — OpenAI, OpenRouter (hundreds of models), Groq, Together, DeepInfra, Fireworks, Mistral, local Ollama / vLLM / LM Studio, and more. On top of that, ModelMux natively translates for:

- **Anthropic** — `/v1/messages`, streaming and non-streaming
- **Google Gemini** — `generateContent` / `streamGenerateContent`

Mix them freely in a single fallback chain.

## Configuration reference

| Field | Where | Meaning |
|-------|-------|---------|
| `port` | root | Listen port (default `8787`, or `$PORT`) |
| `apiKey` | root | Optional bearer key clients must send (`Authorization: Bearer …`) |
| `providers[]` | root | Backend definitions |
| `providers[].type` | provider | `openai` \| `anthropic` \| `gemini` |
| `providers[].baseUrl` | provider | Upstream base URL (sensible default per type) |
| `providers[].apiKeys[]` | provider | One or more keys, round-robined |
| `providers[].model` | provider | Optional upstream model override |
| `providers[].cooldownMs` | provider | Bench duration after a failure (default `30000`) |
| `routes[]` | root | Ordered `{ match, providers[] }` rules; `match` is a model name or `*` |

## Development

```bash
node --test        # unit + router tests, no framework, no install
npm run dev        # node --watch for live reload
```

The codebase is deliberately small and readable:

```
src/
  index.js            CLI entry
  server.js           HTTP server + OpenAI-compatible routes
  router.js           fallback chain, cooldowns, key round-robin
  config.js           load + validate config, expand ${ENV}
  openai-format.js    OpenAI response/chunk builders
  sse.js              server-sent-event stream parser
  errors.js           typed provider errors
  providers/
    openai.js         passthrough for OpenAI-compatible endpoints
    anthropic.js      OpenAI ⇄ Anthropic translation (+ streaming)
    gemini.js         OpenAI ⇄ Gemini translation (+ streaming)
```

## Roadmap

Being upfront about what's **not** here yet:

- [ ] Tool / function-call translation for the Anthropic and Gemini adapters (OpenAI-compatible providers already pass tools through natively)
- [ ] `Retry-After` header parsing for exact cooldown timing
- [ ] Weighted / least-latency routing strategies (today: ordered fallback + round-robin keys)
- [ ] Optional usage & cost dashboard
- [ ] Ready-made provider presets

PRs for any of these are welcome.

## Contributing

Issues and pull requests welcome. Keep it dependency-free, add a test under `test/` for new logic, and run `node --test` before opening a PR.

## License

[MIT](LICENSE) © IsabellaKelly0o
