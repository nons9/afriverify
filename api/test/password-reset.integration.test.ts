import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'crypto';
import http from 'http';
import '../src/types';
import type { AddressInfo } from 'net';

// Needs a migrated scratch database: TEST_REKEY_DATABASE_URL=postgres://... (same one the re-key test uses) and Redis.
const url = process.env.TEST_REKEY_DATABASE_URL;

test('password reset: link works once, old sessions end, no account leak', { skip: !url }, async () => {
  process.env.DATABASE_URL = url;
  process.env.SESSION_JWT_SECRET = 'test-secret-test-secret-test-secret';
  process.env.NODE_ENV = 'test';
  const express = (await import('express')).default;
  const jwt = (await import('jsonwebtoken')).default;
  const { default: pool } = await import('../src/db');
  const { default: authRouter } = await import('../src/routes/auth');
  const { sessionAuth } = await import('../src/middleware/sessionAuth');
  const { hashPassword } = await import('../src/services/password');

  const app = express();
  app.use(express.json());
  app.use('/v1/auth', authRouter);
  app.get('/whoami', sessionAuth, (req, res) => res.json({ ok: true }));
  const server = http.createServer(app).listen(0);
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const post = (path: string, body: unknown) => fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

  const email = `reset-${Date.now()}@example.test`;
  const dev = (await pool.query(
    `INSERT INTO developers (email, password_hash, company_name, full_name) VALUES ($1,$2,'Co','Test Person') RETURNING id`,
    [email, await hashPassword('old-password-1')]
  )).rows[0];
  try {
    // Same answer whether or not the account exists.
    const a = await (await post('/v1/auth/forgot-password', { email })).json();
    const b = await (await post('/v1/auth/forgot-password', { email: `nobody-${Date.now()}@example.test` })).json();
    assert.deepEqual(a, b);

    const oldSession = jwt.sign({ sub: dev.id, email, company: 'Co' }, process.env.SESSION_JWT_SECRET!, { expiresIn: '7d', });
    assert.equal((await fetch(base + '/whoami', { headers: { authorization: `Bearer ${oldSession}` } })).status, 200);

    const token = 'ab'.repeat(32);
    await pool.query(`INSERT INTO password_reset_tokens (developer_id, token_hash, expires_at) VALUES ($1,$2,NOW() + interval '10 minutes')`,
      [dev.id, createHash('sha256').update(token).digest('hex')]);

    assert.equal((await post('/v1/auth/reset-password', { token: 'cd'.repeat(32), password: 'new-password-1' })).status, 400);
    await new Promise((r) => setTimeout(r, 1100)); // a session issued before the reset must end
    assert.equal((await post('/v1/auth/reset-password', { token, password: 'new-password-1' })).status, 200);
    assert.equal((await post('/v1/auth/reset-password', { token, password: 'another-pass-2' })).status, 400, 'link works once');

    assert.equal((await post('/v1/auth/login', { email, password: 'old-password-1' })).status, 401);
    assert.equal((await post('/v1/auth/login', { email, password: 'new-password-1' })).status, 200);
    assert.equal((await fetch(base + '/whoami', { headers: { authorization: `Bearer ${oldSession}` } })).status, 401, 'old session ended');

    await pool.query(`INSERT INTO password_reset_tokens (developer_id, token_hash, expires_at) VALUES ($1,$2,NOW() - interval '1 minute')`,
      [dev.id, createHash('sha256').update('ef'.repeat(32)).digest('hex')]);
    assert.equal((await post('/v1/auth/reset-password', { token: 'ef'.repeat(32), password: 'third-pass-3' })).status, 400, 'expired link');
  } finally {
    await pool.query('DELETE FROM developers WHERE id = $1', [dev.id]);
    server.close();
    const redis = (await import('../src/redis')).default;
    await redis.del(`pwchg:${dev.id}`);
    await pool.end();
    redis.disconnect();
  }
});
