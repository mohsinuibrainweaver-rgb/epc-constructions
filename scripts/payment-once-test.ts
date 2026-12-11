// Checks that a new payment can be saved again (a retry after a slow or failed answer, a double tap) without ever making a second one.
// Run: npx vite-node scripts/payment-once-test.ts
import 'fake-indexeddb/auto'
import assert from 'node:assert/strict'
import { db, uid } from '../src/db/db'
import { savePayment, type PaymentInput } from '../src/db/actions'

const input = (id: string, over: Partial<PaymentInput> = {}): PaymentInput => ({
  id,
  projectId: 'proj',
  date: '2026-12-10',
  amount: 50000,
  category: 'material',
  purpose: 'Cement',
  status: 'paid',
  mode: 'bank',
  paidBy: 'investor',
  addedBy: 'tester',
  ...over,
})
const file = () => new File([new Uint8Array([1, 2, 3])], 'note.mp3', { type: 'audio/mpeg' })
const count = async () => (await db.payments.toArray()).length

// 1. Saving the same new payment twice leaves one payment and one set of files.
const a = uid()
await savePayment(input(a), [file()], [], { createOnce: true })
await savePayment(input(a), [file()], [], { createOnce: true })
assert.equal(await count(), 1)
assert.equal((await db.attachments.toArray()).length, 1, 'files are not added a second time')

// 2. A second tap while the first save is still running (both start at once) also leaves one.
const b = uid()
await Promise.all([savePayment(input(b, { amount: 7000 }), [], [], { createOnce: true }), savePayment(input(b, { amount: 7000 }), [], [], { createOnce: true })])
assert.equal(await count(), 2)
assert.equal((await db.payments.where('id').equals(b).toArray()).length, 1)

// 3. A retry does not overwrite what the first save wrote (a late, changed form cannot rewrite a saved payment).
const c = uid()
await savePayment(input(c, { amount: 1000 }), [], [], { createOnce: true })
await savePayment(input(c, { amount: 9999 }), [], [], { createOnce: true })
assert.equal((await db.payments.get(c))?.amount, 1000)

// 4. Different payments (a new id each) are all kept: "save and add another" still makes separate payments.
await savePayment(input(uid()), [], [], { createOnce: true })
await savePayment(input(uid()), [], [], { createOnce: true })
assert.equal(await count(), 5)

// 5. Editing still works as before (no createOnce): the saved payment changes, no new one appears.
await savePayment(input(a, { amount: 60000 }), [], [])
assert.equal((await db.payments.get(a))?.amount, 60000)
assert.equal(await count(), 5)

// 6. Without an id (old callers) a payment is still created.
const made = await savePayment({ ...input('x'), id: undefined }, [], [])
assert.ok(made && (await db.payments.get(made)))

console.log('payment-once-test: all checks passed')
