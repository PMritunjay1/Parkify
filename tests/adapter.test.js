import test from 'node:test'
import assert from 'node:assert/strict'
import api from '../netlify/functions/api.js'

test('anonymous session lookup stays private and checks the site origin', async () => {
  const original = process.env.APP_ORIGIN
  process.env.APP_ORIGIN = 'https://parkify.test'
  try {
    const response = await api(new Request('https://parkify.test/api/session'))
    assert.equal(response.status, 200)
    assert.equal(await response.json(), null)
    assert.equal(response.headers.get('Cache-Control'), 'private, no-store')
    assert.equal((await api(new Request('https://other.test/api/session'))).status, 403)
  } finally {
    if (original === undefined) delete process.env.APP_ORIGIN
    else process.env.APP_ORIGIN = original
  }
})
