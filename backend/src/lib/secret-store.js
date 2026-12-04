const crypto = require('crypto');
const { prisma } = require('./prisma');

function encryptionKey() {
  const configured = process.env.SETTINGS_ENCRYPTION_KEY;
  if (configured && /^[a-f0-9]{64}$/i.test(configured)) return Buffer.from(configured, 'hex');
  const jwtSecret = process.env.JWT_SECRET;
  if (!jwtSecret || jwtSecret.length < 32) throw new Error('ตั้งค่า SETTINGS_ENCRYPTION_KEY (64 hex characters) ก่อนบันทึก API key');
  return Buffer.from(crypto.hkdfSync('sha256', Buffer.from(jwtSecret), Buffer.from('otop-oss-settings-v1'), Buffer.from('integration-secrets'), 32));
}

function encrypt(value) {
  const nonce = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', encryptionKey(), nonce);
  const ciphertext = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return { ciphertext: ciphertext.toString('base64'), nonce: nonce.toString('hex'), authTag: cipher.getAuthTag().toString('hex') };
}

function decrypt(record) {
  const decipher = crypto.createDecipheriv('aes-256-gcm', encryptionKey(), Buffer.from(record.nonce, 'hex'));
  decipher.setAuthTag(Buffer.from(record.authTag, 'hex'));
  return Buffer.concat([decipher.update(Buffer.from(record.ciphertext, 'base64')), decipher.final()]).toString('utf8');
}

async function getIntegrationSecret(key) {
  const record = await prisma.systemIntegration.findUnique({ where: { key } });
  return record ? decrypt(record) : null;
}

module.exports = { encrypt, decrypt, getIntegrationSecret };
