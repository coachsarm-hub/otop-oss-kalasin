const crypto = require('crypto');

const SCRYPT_PARAMS = { N: 16384, r: 8, p: 1, keylen: 64 };

function hashPassword(password) {
  return new Promise((resolve, reject) => {
    const salt = crypto.randomBytes(16).toString('hex');
    crypto.scrypt(password, salt, SCRYPT_PARAMS.keylen, SCRYPT_PARAMS, (err, derivedKey) => {
      if (err) return reject(err);
      return resolve(`scrypt$${salt}$${derivedKey.toString('hex')}`);
    });
  });
}

function verifyPassword(password, storedHash) {
  return new Promise((resolve, reject) => {
    if (!storedHash || typeof storedHash !== 'string') return resolve(false);
    const parts = storedHash.split('$');
    if (parts.length !== 3 || parts[0] !== 'scrypt') return resolve(false);
    const [, salt, keyHex] = parts;
    const expectedBuf = Buffer.from(keyHex, 'hex');
    crypto.scrypt(password, salt, expectedBuf.length, SCRYPT_PARAMS, (err, derivedKey) => {
      if (err) return reject(err);
      if (derivedKey.length !== expectedBuf.length) return resolve(false);
      return resolve(crypto.timingSafeEqual(derivedKey, expectedBuf));
    });
  });
}

module.exports = { hashPassword, verifyPassword };
