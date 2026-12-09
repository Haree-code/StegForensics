import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { userRepository } from '../src/repositories/user.repository.js';

describe('B2 Validation Parity & Injection Hardening', () => {
  const app = createApp();

  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(userRepository, 'findByEmail').mockResolvedValue(null);
  });

  const invalidRegisterCases = [
    { label: 'name too short', body: { name: 'A', email: 'a@example.com', password: 'Str0ng!Passw0rd' } },
    { label: 'name too long', body: { name: 'A'.repeat(81), email: 'a@example.com', password: 'Str0ng!Passw0rd' } },
    { label: 'malformed email', body: { name: 'Jane Doe', email: 'not-an-email', password: 'Str0ng!Passw0rd' } },
    { label: 'unicode lookalike email', body: { name: 'Jane Doe', email: 'jаne@example.com', password: 'Str0ng!Passw0rd' } },
    { label: 'NUL byte in email', body: { name: 'Jane Doe', email: 'jane\0@example.com', password: 'Str0ng!Passw0rd' } },
    { label: 'password < 12 chars', body: { name: 'Jane Doe', email: 'jane@example.com', password: 'Sh0rt!pw' } },
    { label: 'password missing uppercase', body: { name: 'Jane Doe', email: 'jane@example.com', password: 'longlower!pass1' } },
    { label: 'password missing lowercase', body: { name: 'Jane Doe', email: 'jane@example.com', password: 'LONGLOWER!PASS1' } },
    { label: 'password missing digit', body: { name: 'Jane Doe', email: 'jane@example.com', password: 'LongLower!pass' } },
    { label: 'password missing symbol', body: { name: 'Jane Doe', email: 'jane@example.com', password: 'LongLower1pass' } },
    {
      label: 'mismatched confirmPassword',
      body: { name: 'Jane Doe', email: 'jane@example.com', password: 'Str0ng!Passw0rd', confirmPassword: 'Different1!pass' },
    },
    {
      label: 'unexpected role field (mass assignment attempt)',
      body: { name: 'Jane Doe', email: 'jane@example.com', password: 'Str0ng!Passw0rd', role: 'ADMIN' },
    },
    {
      label: 'SQL injection payload in email',
      body: { name: 'Jane Doe', email: "' OR 1=1 --", password: 'Str0ng!Passw0rd' },
    },
  ];

  it.each(invalidRegisterCases)('rejects $label with 422', async ({ body }) => {
    const res = await request(app).post('/api/v1/auth/register').send(body);
    expect(res.status).toBe(422);
    expect(res.body.success).toBe(false);
    expect(Array.isArray(res.body.errors)).toBe(true);
  });

  it('rejects empty login password and malformed login email with 422', async () => {
    const emptyPw = await request(app).post('/api/v1/auth/login').send({
      email: 'jane@example.com',
      password: '',
    });
    expect(emptyPw.status).toBe(422);

    const badEmail = await request(app).post('/api/v1/auth/login').send({
      email: 'bad-email',
      password: 'whatever',
    });
    expect(badEmail.status).toBe(422);
  });
});
