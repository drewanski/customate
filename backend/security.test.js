import assert from 'node:assert/strict';
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import test, { after, before } from 'node:test';
import express from 'express';
import mongoose from 'mongoose';
import authRoutes from './routes/auth.js';

const GENERIC_RECOVERY_MESSAGE =
  'If an account exists for the provided email address, a verification code will be sent.';

let server;
let baseUrl;

before(async () => {
  // Keep this harness isolated from any configured application database.
  mongoose.set('bufferTimeoutMS', 0);

  const app = express();
  // One local proxy hop is sufficient for the forwarded test address and
  // avoids enabling the permissive setting that would weaken rate limiting.
  app.set('trust proxy', 1);
  app.use(express.json());
  app.use('/api/auth', authRoutes);

  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  await mongoose.disconnect();
});

async function post(path, body, ip = '198.51.100.10') {
  const response = await fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-forwarded-for': ip,
    },
    body: JSON.stringify(body),
  });
  const text = await response.text();
  let parsedBody = {};
  try {
    parsedBody = JSON.parse(text);
  } catch {
    parsedBody = { raw: text };
  }
  return { status: response.status, body: parsedBody };
}

test('password recovery limiter counts invalid requests and blocks the sixth request', async () => {
  const ip = '198.51.100.20';
  const responses = [];
  for (let index = 0; index < 6; index += 1) {
    responses.push(await post('/api/auth/forgot-password', {}, ip));
  }

  assert.deepEqual(responses.slice(0, 5).map(({ status }) => status), [400, 400, 400, 400, 400]);
  assert.equal(responses[5].status, 429);
  assert.equal(responses[5].body.message, GENERIC_RECOVERY_MESSAGE);
});

test('forgot-password input validation does not disclose account state', async () => {
  const invalidEmail = await post(
    '/api/auth/forgot-password',
    { email: 'not-an-email' },
    '198.51.100.21',
  );
  assert.equal(invalidEmail.status, 400);

  const missingEmail = await post(
    '/api/auth/forgot-password',
    {},
    '198.51.100.22',
  );
  assert.equal(missingEmail.status, 400);
});

test('forgot-password returns one generic response for a valid email lookup failure', async () => {
  const response = await post(
    '/api/auth/forgot-password',
    { email: 'nonexistent@example.com' },
    '198.51.100.26',
  );
  assert.equal(response.status, 202);
  assert.deepEqual(response.body, { message: GENERIC_RECOVERY_MESSAGE });
});

test('reset-password-by-otp rejects malformed codes before any database lookup', async () => {
  const response = await post(
    '/api/auth/reset-password-by-otp',
    { email: 'customer@example.com', code: '12345', newPassword: 'correct horse battery staple' },
    '198.51.100.23',
  );
  assert.equal(response.status, 400);
  assert.match(response.body.message, /6-digit code/i);
});

test('legacy unauthenticated contact reset is no longer registered', async () => {
  const response = await post(
    '/api/auth/change-password-by-contact',
    { contact: 'customer@example.com', newPassword: 'attacker-controlled-password' },
    '198.51.100.24',
  );
  assert.equal(response.status, 404);
});

test('caller-supplied JWT reset route is retired', async () => {
  const response = await post(
    '/api/auth/reset-password',
    { token: 'attacker-controlled-token', newPassword: 'attacker-controlled-password' },
    '198.51.100.25',
  );
  assert.equal(response.status, 410);
});

test('source regression checks preserve anti-enumeration and single-use protections', async () => {
  const source = await readFile(new URL('./routes/auth.js', import.meta.url), 'utf8');

  assert.match(source, /router\.post\('\/forgot-password', passwordRecoveryRequestLimiter/);
  assert.match(source, /res\.status\(202\)\.json\(\{ message: PASSWORD_RECOVERY_MESSAGE/);
  assert.doesNotMatch(source, /No account is registered with that email address/);
  assert.doesNotMatch(source, /change-password-by-contact/);
  assert.match(source, /PasswordResetOtp\.findOneAndDelete\(\{/);
  assert.match(source, /attempts: \{ \$lt: OTP_MAX_ATTEMPTS \}/);
  assert.match(source, /router\.post\('\/reset-password', \(_req, res\) => res\.status\(410\)/);
});
