// Checks that settlement proof files are saved, kept while editing, and can be removed without affecting payment attachments.
import 'fake-indexeddb/auto'
import assert from 'node:assert/strict'
import { db } from '../src/db/db'
import { saveTransfer } from '../src/db/actions'

const pdf = new File(['%PDF'], 'Bank slip.pdf', { type: 'application/pdf' })
const image = new Blob(['png'], { type: 'image/png' })
const id = await saveTransfer(
  { projectId: 'p', memberId: 'm', date: '2026-12-17', amount: 100_000, kind: 'fee', note: 'First proof' },
  [pdf, image],
)

let rows = await db.attachments.where('transferId').equals(id).toArray()
assert.equal(rows.length, 2)
assert.ok(rows.every((row) => row.transferId === id && !row.paymentId))
assert.equal(rows.find((row) => row.name.endsWith('.pdf'))?.name, 'Bank slip.pdf')

await saveTransfer(
  { id, projectId: 'p', memberId: 'm', date: '2026-12-18', amount: 90_000, kind: 'fee', note: 'Corrected' },
  [],
  [rows[0].id],
)
rows = await db.attachments.where('transferId').equals(id).toArray()
assert.equal(rows.filter((row) => !row.deletedAt).length, 1)
assert.equal((await db.transfers.get(id))?.amount, 90_000)

console.log('transfer files: all checks passed')
