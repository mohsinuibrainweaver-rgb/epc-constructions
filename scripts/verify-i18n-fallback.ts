import assert from 'node:assert/strict'
import { interpolate } from '../src/lib/format'
import { fallbackLabel } from '../src/lib/labels'

assert.equal(fallbackLabel('status.needsReview'), 'Needs Review')
assert.equal(fallbackLabel('misc.stored_without_label'), 'Stored without label')
assert.equal(fallbackLabel(undefined), 'Unknown')
assert.equal(interpolate(undefined, { amount: 10 }), '')
assert.equal(interpolate('Paid {amount}', { amount: 10 }), 'Paid 10')

console.log('i18n fallback checks passed')
