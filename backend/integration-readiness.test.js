import assert from 'node:assert/strict';
import test from 'node:test';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import nodemailer from 'nodemailer';
import User from './models/User.js';
import PasswordResetOtp from './models/PasswordResetOtp.js';
import { createHash, randomUUID } from 'node:crypto';

const mongoUri = process.env.MONGO_TEST_URI;
const smtpReady = Boolean(
  process.env.SMTP_TEST_HOST &&
  process.env.SMTP_TEST_PORT &&
  process.env.SMTP_TEST_USER &&
  process.env.SMTP_TEST_PASS,
);

test('MongoDB password recovery integration (isolated test URI)', { skip: !mongoUri }, async () => {
  assert.notEqual(
    mongoUri,
    process.env.MONGO_URI,
    'MONGO_TEST_URI must not be the production/application MONGO_URI',
  );

  const connection = await mongoose.createConnection(mongoUri).asPromise();
  const IntegrationUser = connection.model('IntegrationUser', User.schema);
  const IntegrationOtp = connection.model('IntegrationPasswordResetOtp', PasswordResetOtp.schema);
  const email = `security-test-${randomUUID()}@example.invalid`;

  try {
    const passwordHash = await bcrypt.hash('integration-password', 10);
    const user = await IntegrationUser.create({
      name: 'Security Integration Test',
      email,
      password: passwordHash,
    });
    const code = '123456';
    const otp = await IntegrationOtp.create({
      email,
      codeHash: createHash('sha256').update(code).digest('hex'),
      expiresAt: new Date(Date.now() + 5 * 60 * 1000),
    });

    assert.equal(await bcrypt.compare('integration-password', user.password), true);
    assert.equal(await bcrypt.compare('wrong-password', user.password), false);
    assert.equal(
      createHash('sha256').update(code).digest('hex'),
      otp.codeHash,
    );

    // Mirrors the production atomic-consumption predicate and proves a second
    // request cannot consume the same OTP record.
    const consumed = await IntegrationOtp.findOneAndDelete({
      _id: otp._id,
      codeHash: otp.codeHash,
      attempts: { $lt: 3 },
      expiresAt: { $gt: new Date() },
    });
    assert.ok(consumed);
    assert.equal(await IntegrationOtp.findById(otp._id), null);
  } finally {
    await IntegrationOtp.deleteMany({ email });
    await IntegrationUser.deleteMany({ email });
    await connection.close();
  }
});

test('SMTP verification/delivery integration (explicit test environment only)', { skip: !smtpReady }, async () => {
  const transport = nodemailer.createTransport({
    host: process.env.SMTP_TEST_HOST,
    port: Number(process.env.SMTP_TEST_PORT),
    secure: process.env.SMTP_TEST_SECURE === '1',
    requireTLS: process.env.SMTP_TEST_SECURE !== '1',
    auth: {
      user: process.env.SMTP_TEST_USER,
      pass: process.env.SMTP_TEST_PASS,
    },
    connectionTimeout: 8000,
    greetingTimeout: 8000,
    socketTimeout: 15000,
  });

  await transport.verify();

  // Verification is safe by default. Sending requires an explicit opt-in and
  // a designated test recipient so this suite cannot mail real users by
  // accident.
  if (process.env.SMTP_TEST_ALLOW_SEND === '1') {
    assert.ok(process.env.SMTP_TEST_TO, 'SMTP_TEST_TO is required when sending is enabled');
    await transport.sendMail({
      from: process.env.SMTP_TEST_FROM || process.env.SMTP_TEST_USER,
      to: process.env.SMTP_TEST_TO,
      subject: 'CustoMate isolated integration test',
      text: 'This is an explicitly authorized SMTP integration test.',
    });
  }

  transport.close();
});
