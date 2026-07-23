#!/usr/bin/env node
import { loadConfig } from './config.js';
import { createGateway } from './server.js';
import { log } from './log.js';

const args = process.argv.slice(2);
const configPath = args.find((a) => !a.startsWith('-'));

let config;
try {
  config = loadConfig(configPath);
} catch (e) {
  log.error(e.message);
  process.exit(1);
}

const server = createGateway(config, log);
server.listen(config.port, () => {
  log.info(`ModelMux listening on http://localhost:${config.port}`);
  log.info(`providers: ${config.providers.map((p) => `${p.name}(${p.type})`).join(', ')}`);
  log.info(`point any OpenAI-compatible client at http://localhost:${config.port}/v1`);
});
