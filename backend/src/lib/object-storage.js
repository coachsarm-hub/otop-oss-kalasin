const crypto = require('crypto');
const fs = require('fs/promises');
const path = require('path');

function getStorageConfig(env = process.env) {
  const provider = (env.OBJECT_STORAGE_PROVIDER || 'local').toLowerCase() === 's3' ? 's3' : 'local';
  const storageDir = path.resolve(env.OBJECT_STORAGE_DIR || path.join(process.cwd(), 'storage'));
  const endpoint = (env.S3_ENDPOINT || '').replace(/\/+$/, '');
  const bucket = env.S3_BUCKET || '';
  const region = env.S3_REGION || 'auto';
  const accessKeyId = env.S3_ACCESS_KEY_ID || '';
  const secretAccessKey = env.S3_SECRET_ACCESS_KEY || '';
  const s3Ready = provider === 's3' && Boolean(endpoint && bucket && accessKeyId && secretAccessKey);
  return {
    provider: s3Ready ? 's3' : 'local',
    storageMode: s3Ready ? 'S3_COMPATIBLE' : 'LOCAL_DISK',
    storageDir,
    s3: { endpoint, bucket, region, accessKeyId, secretAccessKey },
  };
}

function resolveStoredPath(objectKey, storageDir) {
  const filePath = path.resolve(storageDir, objectKey);
  if (!filePath.startsWith(`${storageDir}${path.sep}`)) {
    throw new Error('Invalid object key');
  }
  return filePath;
}

function hmacSha256(key, data) {
  return crypto.createHmac('sha256', key).update(data).digest();
}

function signS3Request({ method, url, region, accessKeyId, secretAccessKey, bodyBuffer = Buffer.alloc(0), contentType = '' }) {
  const parsed = new URL(url);
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const payloadHash = crypto.createHash('sha256').update(bodyBuffer).digest('hex');

  const headers = {
    host: parsed.host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
  };
  if (contentType) headers['content-type'] = contentType;

  const sortedKeys = Object.keys(headers).sort();
  const canonicalHeaders = sortedKeys.map((k) => `${k}:${headers[k]}\n`).join('');
  const signedHeaders = sortedKeys.join(';');
  const canonicalRequest = [
    method.toUpperCase(),
    parsed.pathname,
    parsed.searchParams.toString(),
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n');

  const credentialScope = `${dateStamp}/${region}/s3/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    crypto.createHash('sha256').update(canonicalRequest).digest('hex'),
  ].join('\n');

  const kDate = hmacSha256(`AWS4${secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, region);
  const kService = hmacSha256(kRegion, 's3');
  const kSigning = hmacSha256(kService, 'aws4_request');
  const signature = crypto.createHmac('sha256', kSigning).update(stringToSign).digest('hex');

  return {
    ...headers,
    Authorization: `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
  };
}

async function putObject({ objectKey, buffer, contentType, env = process.env, fetchImpl = fetch }) {
  const config = getStorageConfig(env);
  if (config.provider === 's3') {
    const encodedKey = objectKey.split('/').map(encodeURIComponent).join('/');
    const targetUrl = `${config.s3.endpoint}/${encodeURIComponent(config.s3.bucket)}/${encodedKey}`;
    const headers = signS3Request({
      method: 'PUT',
      url: targetUrl,
      region: config.s3.region,
      accessKeyId: config.s3.accessKeyId,
      secretAccessKey: config.s3.secretAccessKey,
      bodyBuffer: buffer,
      contentType,
    });
    const res = await fetchImpl(targetUrl, { method: 'PUT', headers, body: buffer, signal: AbortSignal.timeout(15_000) });
    if (!res.ok) {
      const error = new Error(`S3_PUT_FAILED_${res.status}`);
      error.status = 502;
      throw error;
    }
    return { storageMode: config.storageMode, objectKey };
  }

  const filePath = resolveStoredPath(objectKey, config.storageDir);
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const temporaryPath = `${filePath}.${crypto.randomUUID()}.tmp`;
  await fs.writeFile(temporaryPath, buffer, { flag: 'wx', mode: 0o600 });
  await fs.rename(temporaryPath, filePath);
  return { storageMode: config.storageMode, objectKey, filePath };
}

async function getObjectBuffer({ objectKey, env = process.env, fetchImpl = fetch }) {
  const config = getStorageConfig(env);
  if (config.provider === 's3') {
    const encodedKey = objectKey.split('/').map(encodeURIComponent).join('/');
    const targetUrl = `${config.s3.endpoint}/${encodeURIComponent(config.s3.bucket)}/${encodedKey}`;
    const headers = signS3Request({
      method: 'GET',
      url: targetUrl,
      region: config.s3.region,
      accessKeyId: config.s3.accessKeyId,
      secretAccessKey: config.s3.secretAccessKey,
    });
    const res = await fetchImpl(targetUrl, { method: 'GET', headers, signal: AbortSignal.timeout(15_000) });
    if (res.status === 404) return null;
    if (!res.ok) {
      const error = new Error(`S3_GET_FAILED_${res.status}`);
      error.status = 502;
      throw error;
    }
    return Buffer.from(await res.arrayBuffer());
  }

  const filePath = resolveStoredPath(objectKey, config.storageDir);
  try {
    return await fs.readFile(filePath);
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

async function scanBufferForMalware(buffer, { contentType, originalName, webhookUrl = process.env.MALWARE_SCAN_WEBHOOK_URL, fetchImpl = fetch } = {}) {
  if (!webhookUrl) {
    return { status: 'PENDING', reason: 'SCANNER_NOT_CONFIGURED' };
  }
  const res = await fetchImpl(webhookUrl, {
    method: 'POST',
    signal: AbortSignal.timeout(10_000),
    headers: {
      'Content-Type': 'application/octet-stream',
      'X-File-Content-Type': contentType || 'application/octet-stream',
      'X-File-Name': encodeURIComponent(originalName || 'upload.bin'),
    },
    body: buffer,
  });
  if (!res.ok) {
    const error = new Error(`MALWARE_SCAN_FAILED_${res.status}`);
    error.status = 502;
    throw error;
  }
  const json = await res.json().catch(() => ({}));
  if (json.infected === true || json.status === 'INFECTED') {
    return { status: 'INFECTED', reason: json.reason || 'MALWARE_DETECTED' };
  }
  return { status: 'CLEAN', reason: json.reason || 'OK' };
}

module.exports = {
  getStorageConfig,
  resolveStoredPath,
  signS3Request,
  putObject,
  getObjectBuffer,
  scanBufferForMalware,
};
