import { createServer } from 'node:http';
import { Router } from './router.js';

export function createGateway(config, log) {
  const router = new Router(config, log);

  return createServer(async (req, res) => {
    try {
      if (req.method === 'GET' && req.url === '/health') return json(res, 200, { status: 'ok' });
      if (req.method === 'GET' && req.url === '/v1/models') return json(res, 200, listModels(config));
      if (req.method === 'POST' && req.url === '/v1/chat/completions') {
        return await handleChat(req, res, config, router, log);
      }
      return json(res, 404, { error: { message: 'not found' } });
    } catch (e) {
      log.error(e.stack || String(e));
      if (!res.headersSent) json(res, 500, { error: { message: 'internal error' } });
    }
  });
}

async function handleChat(req, res, config, router, log) {
  if (config.apiKey) {
    if ((req.headers.authorization || '') !== `Bearer ${config.apiKey}`) {
      return json(res, 401, { error: { message: 'invalid gateway api key' } });
    }
  }

  const body = await readJson(req);
  if (!body || !Array.isArray(body.messages)) {
    return json(res, 400, { error: { message: 'request body must include messages[]' } });
  }

  const controller = new AbortController();
  req.on('close', () => controller.abort());

  let result;
  try {
    result = await router.dispatch(body, controller.signal);
  } catch (e) {
    return json(res, e.status || 502, { error: { message: e.message } });
  }

  if (!result.stream) {
    res.setHeader('x-modelmux-provider', result.provider);
    return json(res, 200, result.response);
  }

  // Once upstream returns 200 we commit to it; a mid-stream failure can't fall back
  // because headers are already sent. (ponytail: acceptable — fallback covers connect-time failures)
  res.writeHead(200, {
    'content-type': 'text/event-stream',
    'cache-control': 'no-cache',
    connection: 'keep-alive',
    'x-modelmux-provider': result.provider,
  });
  try {
    for await (const c of result.iterator) {
      res.write(`data: ${JSON.stringify(c)}\n\n`);
    }
  } catch (e) {
    log.warn(`stream interrupted (${result.provider}): ${e.message}`);
  }
  res.write('data: [DONE]\n\n');
  res.end();
}

function listModels(config) {
  const ids = new Set();
  for (const r of config.routes) if (r.match !== '*') ids.add(r.match);
  for (const p of config.providers) if (p.model) ids.add(p.model);
  return { object: 'list', data: [...ids].map((id) => ({ id, object: 'model', owned_by: 'modelmux' })) };
}

function json(res, status, obj) {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(obj));
}

function readJson(req) {
  return new Promise((resolve) => {
    let data = '';
    req.on('data', (c) => {
      data += c;
      if (data.length > 5_000_000) req.destroy(); // cap oversized bodies at ~5MB
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(data));
      } catch {
        resolve(null);
      }
    });
    req.on('error', () => resolve(null));
  });
}
