import { createApp } from './app.js';
import { config } from './config/env.js';
import { logger } from './config/logger.js';
import { closePool } from './db/pool.js';
import { jobQueue } from './jobs/jobQueue.js';
import { initToolRegistry } from './forensic/tools/toolRegistry.js';
import { registerAnalysisCancelHook, registerAnalysisEnqueueHook } from './services/analysis.service.js';

void initToolRegistry();
registerAnalysisEnqueueHook((id) => jobQueue.enqueue(id));
registerAnalysisCancelHook((id) => {
  jobQueue.cancel(id);
});
jobQueue.start();

const app = createApp();

const server = app.listen(config.PORT, () => {
  logger.info(
    { port: config.PORT, env: config.NODE_ENV, apiPrefix: config.API_PREFIX },
    'StegoForensics backend listening',
  );
});

async function shutdown(signal: string): Promise<void> {
  logger.info({ signal }, 'Shutting down server');
  jobQueue.stop();
  server.close(async () => {
    await closePool();
    process.exit(0);
  });
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
