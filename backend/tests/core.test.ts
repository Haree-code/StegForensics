import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import * as poolModule from '../src/db/pool.js';
import { createApp } from '../src/app.js';

describe('B1 Core Infrastructure', () => {
  const app = createApp();

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('returns 200 on GET /api/v1/health when database is connected', async () => {
    vi.spyOn(poolModule, 'checkDatabaseHealth').mockResolvedValueOnce(true);

    const res = await request(app).get('/api/v1/health');
    expect(res.status).toBe(200);
    expect(res.headers['x-request-id']).toBeTruthy();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.body).toEqual({
      success: true,
      message: 'Service is healthy',
      data: {
        status: 'ok',
        database: 'connected',
      },
    });
  });

  it('returns 503 on GET /api/v1/health when database is unavailable', async () => {
    vi.spyOn(poolModule, 'checkDatabaseHealth').mockResolvedValueOnce(false);

    const res = await request(app).get('/api/v1/health');
    expect(res.status).toBe(503);
    expect(res.body.data.database).toBe('disconnected');
  });

  it('returns configured upload limits on GET /api/v1/files/limits', async () => {
    const res = await request(app).get('/api/v1/files/limits');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.maxFileSizeBytes).toBe(26_214_400);
    expect(res.body.data.allowedExtensions).toContain('.png');
    expect(res.body.data.allowedMimeTypes).toContain('image/png');
  });

  it('returns standard 404 error envelope for unknown routes', async () => {
    const res = await request(app).get('/api/v1/does-not-exist');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({
      success: false,
      message: 'Endpoint not found',
      code: 'ROUTE_NOT_FOUND',
    });
  });

  it('rejects malformed JSON bodies with 400', async () => {
    const res = await request(app)
      .post('/api/v1/files/limits')
      .set('Content-Type', 'application/json')
      .send('{bad-json');
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.code).toBe('INVALID_JSON');
  });
});
