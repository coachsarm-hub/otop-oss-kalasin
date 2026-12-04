const test = require('node:test');
const assert = require('node:assert/strict');
const {
  renderTemplate,
  plainTextToHtml,
  resolveEmailConfig,
  renderTemplateFromDb,
  sendResendEmail,
} = require('../src/lib/mailer');
const { NotificationQueue, createNotificationHandler } = require('../src/lib/queue');

test('renderTemplate substitutes variables and plainTextToHtml escapes HTML', () => {
  const rendered = renderTemplate('สวัสดี {{displayName}} ลิงก์: {{inviteUrl}}', {
    displayName: 'สมชาย',
    inviteUrl: 'https://oss.example.org/invite/abc',
  });
  assert.equal(rendered, 'สวัสดี สมชาย ลิงก์: https://oss.example.org/invite/abc');

  const html = plainTextToHtml('<script>alert(1)</script>\nบรรทัดสอง');
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;<br>บรรทัดสอง'));
});

test('resolveEmailConfig prefers secret store and falls back to env', async () => {
  const config = await resolveEmailConfig({
    getSecret: async (key) => (key === 'RESEND_API_KEY' ? 're_secret_123' : null),
    env: { EMAIL_FROM: 'OTOP OSS <noreply@example.org>' },
  });
  assert.deepEqual(config, {
    apiKey: 're_secret_123',
    from: 'OTOP OSS <noreply@example.org>',
    configured: true,
  });
});

test('sendResendEmail posts payload and marks 5xx as retriable', async () => {
  let captured = null;
  const okResult = await sendResendEmail({
    to: 'officer@example.org',
    subject: 'ทดสอบ',
    text: 'ข้อความทดสอบ',
    apiKey: 're_test_key',
    from: 'OTOP OSS <noreply@example.org>',
    fetchImpl: async (url, init) => {
      captured = { url, init };
      return { ok: true, status: 200, json: async () => ({ id: 'email_1' }) };
    },
  });
  assert.equal(okResult.id, 'email_1');
  assert.equal(captured.url, 'https://api.resend.com/emails');
  assert.equal(captured.init.headers.Authorization, 'Bearer re_test_key');

  await assert.rejects(
    () => sendResendEmail({
      to: 'officer@example.org',
      subject: 'ทดสอบ',
      text: 'ข้อความทดสอบ',
      apiKey: 're_test_key',
      from: 'OTOP OSS <noreply@example.org>',
      fetchImpl: async () => ({ ok: false, status: 503 }),
    }),
    (err) => err.status === 503 && err.retriable === true
  );
});

test('createNotificationHandler skips when unconfigured and delivers via DB template when configured', async () => {
  const skipHandler = createNotificationHandler({
    getEmailConfig: async () => ({ apiKey: '', from: '', configured: false }),
  });
  const skipped = await skipHandler({
    id: 'job-1',
    channel: 'EMAIL',
    subject: 'แจ้งเตือน',
    payload: { to: 'user@example.org' },
  });
  assert.deepEqual(skipped, { skipped: true, reason: 'EMAIL_UNCONFIGURED' });

  let sentPayload = null;
  const db = {
    user: {
      findUnique: async ({ where }) => (where.id === 'u-1' ? { email: 'user@example.org', active: true } : null),
    },
    emailTemplate: {
      findUnique: async ({ where }) =>
        where.key === 'service_request_created'
          ? { subject: 'รับคำขอ {{subject}} แล้ว', body: 'สถานะปัจจุบัน: {{status}}' }
          : null,
    },
  };
  const sendHandler = createNotificationHandler({
    db,
    getEmailConfig: async () => ({ apiKey: 're_key', from: 'OTOP <no-reply@example.org>', configured: true }),
    renderTemplate: (args) => renderTemplateFromDb({ ...args, db }),
    sendEmail: async (args) => {
      sentPayload = args;
      return { id: 'msg-1' };
    },
  });

  const delivered = await sendHandler({
    id: 'job-2',
    channel: 'EMAIL',
    recipientId: 'u-1',
    subject: 'fallback',
    payload: {
      templateKey: 'service_request_created',
      variables: { subject: 'พัฒนาบรรจุภัณฑ์', status: 'SUBMITTED' },
    },
  });
  assert.deepEqual(delivered, { delivered: true, channel: 'EMAIL' });
  assert.equal(sentPayload.to, 'user@example.org');
  assert.equal(sentPayload.subject, 'รับคำขอ พัฒนาบรรจุภัณฑ์ แล้ว');
  assert.equal(sentPayload.text, 'สถานะปัจจุบัน: SUBMITTED');
});

test('NotificationQueue retries transient email failures and succeeds', async () => {
  let calls = 0;
  const handler = createNotificationHandler({
    getEmailConfig: async () => ({ apiKey: 're_key', from: 'OTOP <no-reply@example.org>', configured: true }),
    sendEmail: async () => {
      calls += 1;
      if (calls === 1) {
        const err = new Error('Resend 502');
        err.retriable = true;
        throw err;
      }
      return { id: 'ok' };
    },
  });
  const queue = new NotificationQueue({ maxRetries: 2, baseBackoffMs: 1, handler });
  queue.enqueue({ channel: 'EMAIL', subject: 'เชิญผู้ใช้', payload: { to: 'a@example.org', fallbackBody: 'สวัสดี' } });
  const results = await queue.drain();
  assert.equal(calls, 2);
  assert.equal(results[0].status, 'RETRY_SCHEDULED');
  assert.equal(results[1].status, 'SUCCEEDED');
});
