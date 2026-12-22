import test from 'node:test'
import assert from 'node:assert/strict'
import { registration } from '../frontend/shared/plate.js'
import rules from '../db/plates.json' with { type: 'json' }

test('recognize state, territory, legacy and Bharat registrations', () => {
  const states = new Set(rules.states.split(' '))
  assert.equal(states.size, 28)
  for (const prefix of [...states, ...'AN CH DD DL JK LA LD PY DN OR TS UA'.split(' ')]) {
    assert.equal(registration(prefix + '01AB1234').number, prefix + '01AB1234')
  }
  for (const [raw, expected] of [
    ['up 52 bf-1491', 'UP52BF1491'],
    ['DL1CAB3456', 'DL01CAB3456'],
    ['24 BH 1234 AA', '24BH1234AA'],
  ]) {
    assert.equal(registration(raw).number, expected)
  }
})
test('reject invalid region, misplaced letters, impossible serials and unsupported BH suffixes', () => {
  for (const raw of [
    '',
    'XX01AB1234',
    'KA00AB1234',
    'UP520000',
    'UP52AB123',
    'UP52AB12345',
    'U552BF1491',
    'DL01A*1234',
    '24BH1234O',
    '24BH0000AB',
    '99BH1234AA',
    '24BH1234ABC',
  ]) {
    assert.ok(registration(raw).error, raw)
  }
})
