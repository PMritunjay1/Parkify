import { randomBytes, scrypt } from 'node:crypto'
function derive(password, salt) {
  return new Promise((resolve, reject) =>
    scrypt(
      password,
      salt,
      64,
      { N: 131072, r: 8, p: 1, maxmem: 160 * 1024 * 1024 },
      (error, key) => (error ? reject(error) : resolve(key)),
    ),
  )
}
export async function hashPassword(password) {
  const salt = randomBytes(16).toString('hex')
  return salt + ':' + (await derive(password, salt)).toString('hex')
}
