import { Router } from 'express';
import { checkDatabaseHealth } from '../db/pool.js';
import { sendSuccess } from '../utils/envelope.js';

export const healthRouter = Router();

healthRouter.get('/', async (_req, res) => {
  const dbHealthy = await checkDatabaseHealth();
  const status = dbHealthy ? 'ok' : 'degraded';
  sendSuccess(res, {
    status: dbHealthy ? 200 : 503,
    message: dbHealthy ? 'Service is healthy' : 'Database unavailable',
    data: {
      status,
      database: dbHealthy ? 'connected' : 'disconnected',
    },
  });
});
