import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const port = Number(process.env.PORT ?? 8787);
const dbPath = process.env.DATABASE_PATH ?? path.resolve(process.cwd(), 'data', 'voxtrace.db');
const staticDir = path.resolve(__dirname, '../../client/dist');

const instance = createApp({
  dbPath,
  staticDir
});

instance.server.listen(port, () => {
  console.log(
    `[VoxTrace-AI] Server listening on http://localhost:${port} (WS: /ws, AI mode: ${instance.intelligence.getMode()})`
  );
});

let shuttingDown = false;
async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[VoxTrace-AI] Received ${signal}, closing gracefully...`);
  await instance.close();
  process.exit(0);
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
