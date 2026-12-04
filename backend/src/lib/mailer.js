const { prisma } = require('./prisma');
const { getIntegrationSecret } = require('./secret-store');

function resolveAppOrigin(env = process.env) {
  const raw = (env.APP_ORIGIN || 'http://localhost:3000').split(',')[0].trim();
  return (raw || 'http://localhost:3000').replace(/\/+$/, '');
}

function renderTemplate(template, variables = {}) {
  return String(template || '').replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_match, key) => {
    const value = variables[key];
    return value === undefined || value === null ? '' : String(value);
  });
}

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function plainTextToHtml(text) {
  return `<div style="font-family:sans-serif;line-height:1.6;color:#1f2937;">${escapeHtml(text).replace(/\r?\n/g, '<br>')}</div>`;
}

async function resolveEmailConfig({ getSecret = getIntegrationSecret, env = process.env } = {}) {
  const [storedKey, storedFrom] = await Promise.all([
    getSecret('RESEND_API_KEY').catch(() => null),
    getSecret('EMAIL_FROM').catch(() => null),
  ]);
  const apiKey = (storedKey || env.RESEND_API_KEY || '').trim();
  const from = (storedFrom || env.EMAIL_FROM || '').trim();
  return { apiKey, from, configured: Boolean(apiKey && from) };
}

async function renderTemplateFromDb({ templateKey, fallbackSubject, fallbackBody, variables = {}, db = prisma }) {
  let template = null;
  if (templateKey && db?.emailTemplate?.findUnique) {
    template = await db.emailTemplate.findUnique({ where: { key: templateKey } }).catch(() => null);
  }
  const subjectTemplate = template?.subject || fallbackSubject || 'แจ้งเตือนจาก OTOP OSS จังหวัดกาฬสินธุ์';
  const bodyTemplate = template?.body || fallbackBody || subjectTemplate;
  const subject = renderTemplate(subjectTemplate, variables).trim();
  const text = renderTemplate(bodyTemplate, variables).trim();
  return { subject, text, html: plainTextToHtml(text) };
}

async function sendResendEmail({ to, subject, text, html, apiKey, from, fetchImpl = fetch }) {
  if (!to || !apiKey || !from) {
    throw new Error('RESEND_CONFIG_MISSING');
  }
  const response = await fetchImpl('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from,
      to: Array.isArray(to) ? to : [to],
      subject,
      text,
      html: html || plainTextToHtml(text),
    }),
    signal: AbortSignal.timeout(10000),
  });

  if (!response.ok) {
    const error = new Error(`Resend API error (${response.status})`);
    error.status = response.status;
    error.retriable = response.status >= 500 || response.status === 429;
    throw error;
  }

  return response.json().catch(() => ({ ok: true }));
}

module.exports = {
  resolveAppOrigin,
  renderTemplate,
  plainTextToHtml,
  resolveEmailConfig,
  renderTemplateFromDb,
  sendResendEmail,
};
