import type { Request, Response } from 'express';
import { config } from '../config/env.js';
import { analysisEventBus } from '../jobs/eventBus.js';
import {
  analysisRepository,
  type AnalysisEventRecord,
  type AnalysisListQuery,
  type AnalysisStatus,
} from '../repositories/analysis.repository.js';
import { analysisService } from '../services/analysis.service.js';
import { sendSuccess } from '../utils/envelope.js';
import { unauthorizedError } from '../utils/errors.js';

function parseListQuery(req: Request): AnalysisListQuery {
  const page = typeof req.query.page === 'number' ? req.query.page : 1;
  const pageSize =
    typeof req.query.pageSize === 'number'
      ? req.query.pageSize
      : config.PAGINATION_DEFAULT_PAGE_SIZE;
  const search = typeof req.query.search === 'string' && req.query.search.length > 0 ? req.query.search : undefined;
  const status = typeof req.query.status === 'string' ? (req.query.status as AnalysisStatus) : undefined;
  const fileType = typeof req.query.fileType === 'string' ? req.query.fileType : undefined;
  const sortBy = (typeof req.query.sortBy === 'string'
    ? req.query.sortBy
    : 'createdAt') as AnalysisListQuery['sortBy'];
  const sortDir = (typeof req.query.sortDir === 'string' ? req.query.sortDir : 'desc') as 'asc' | 'desc';

  return { page, pageSize, search, status, fileType, sortBy, sortDir };
}

export const analysisController = {
  async create(req: Request, res: Response): Promise<void> {
    if (!req.user) throw unauthorizedError('Authentication required');
    const { fileId } = req.body as { fileId: string };
    const created = await analysisService.create({
      userId: req.user.id,
      userEmail: req.user.email,
      fileId,
    });
    sendSuccess(res, {
      status: 201,
      message: 'Analysis created',
      data: created,
    });
  },

  async list(req: Request, res: Response): Promise<void> {
    if (!req.user) throw unauthorizedError('Authentication required');
    const q = parseListQuery(req);
    const result = await analysisService.list(req.user.id, q);
    sendSuccess(res, {
      message: 'Analyses retrieved',
      data: result,
      pagination: result.pagination,
    });
  },

  async get(req: Request, res: Response): Promise<void> {
    if (!req.user) throw unauthorizedError('Authentication required');
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const detail = await analysisService.getById(id, req.user.id);
    sendSuccess(res, {
      message: 'Analysis retrieved',
      data: detail,
    });
  },

  async results(req: Request, res: Response): Promise<void> {
    if (!req.user) throw unauthorizedError('Authentication required');
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const results = await analysisService.getResults(id, req.user.id);
    sendSuccess(res, {
      message: 'Analysis results retrieved',
      data: results,
    });
  },

  async cancel(req: Request, res: Response): Promise<void> {
    if (!req.user) throw unauthorizedError('Authentication required');
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const data = await analysisService.cancel(id, req.user.id, req.user.email);
    sendSuccess(res, {
      message: 'Cancellation requested',
      data,
    });
  },

  async events(req: Request, res: Response): Promise<void> {
    if (!req.user) throw unauthorizedError('Authentication required');
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;

    // Owner-only access check (throws 404 if not found or owned by another user)
    const detail = await analysisService.getById(id, req.user.id);

    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const rawLastId = req.header('Last-Event-ID');
    const afterId = rawLastId && /^\d+$/.test(rawLastId.trim()) ? Number.parseInt(rawLastId.trim(), 10) : 0;

    let closed = false;
    let heartbeatTimer: NodeJS.Timeout | null = null;
    let unsubscribe: (() => void) | null = null;
    const sentIds = new Set<number>();

    const cleanup = () => {
      if (closed) return;
      closed = true;
      if (heartbeatTimer) {
        clearInterval(heartbeatTimer);
        heartbeatTimer = null;
      }
      unsubscribe?.();
      unsubscribe = null;
      if (!res.writableEnded) {
        res.end();
      }
    };

    const writeEvent = (ev: AnalysisEventRecord) => {
      if (closed || res.writableEnded) return;
      if (sentIds.has(ev.id)) return;
      sentIds.add(ev.id);

      if (ev.eventType === 'done') {
        res.write(`id: ${ev.id}\nevent: done\ndata: {}\n\n`);
        cleanup();
        return;
      }
      res.write(`id: ${ev.id}\ndata: ${JSON.stringify(ev.payload)}\n\n`);
    };

    req.on('close', cleanup);

    // Subscribe before querying DB so we don't miss events emitted mid-replay
    const buffered: AnalysisEventRecord[] = [];
    let replaying = true;
    unsubscribe = analysisEventBus.subscribe(id, (ev) => {
      if (replaying) {
        buffered.push(ev);
      } else {
        writeEvent(ev);
      }
    });

    const history = await analysisRepository.getEventsAfter(id, afterId);
    replaying = false;

    for (const ev of history) {
      writeEvent(ev);
    }
    for (const ev of buffered) {
      writeEvent(ev);
    }

    if (closed) return;

    const terminal = ['COMPLETED', 'FAILED', 'CANCELED'].includes(detail.status);
    if (terminal) {
      res.write(`event: done\ndata: {}\n\n`);
      cleanup();
      return;
    }

    heartbeatTimer = setInterval(() => {
      if (!closed && !res.writableEnded) {
        res.write(': heartbeat\n\n');
      }
    }, config.SSE_HEARTBEAT_MS);
  },
};
