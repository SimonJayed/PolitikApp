import test from 'node:test'
import assert from 'node:assert/strict'
import { usableSourceUrl } from './sourceReference.js'

test('source display accepts web citations and rejects malformed or executable links', () => {
  assert.equal(usableSourceUrl('https://www.coa.gov.ph/report'), true)
  assert.equal(usableSourceUrl('https://github.com/bettergovph/open-congress-data'), true)
  for (const value of ['', undefined, '/relative', 'javascript:alert(1)', 'https://user:pass@example.com']) {
    assert.equal(usableSourceUrl(value), false)
  }
})
