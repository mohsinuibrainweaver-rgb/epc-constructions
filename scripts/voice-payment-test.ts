import assert from 'node:assert/strict'
import { parseVoicePayment, type VoiceContext } from '../src/lib/voicePayment'

const ctx: VoiceContext = {
  today: '2026-12-11',
  vendors: [
    { id: 'v1', name: 'Awan Steel Sariya Godown' },
    { id: 'v2', name: 'Al Imran Goods Carriage Contractor' },
    { id: 'v3', name: 'Ismail Haroon' },
  ],
  phases: [
    { id: 'p1', name: 'Foundation' },
    { id: 'p2', name: 'Brown Structure' },
    { id: 'p3', name: 'Grey structure' },
  ],
}

const cases: [string, Record<string, unknown>][] = [
  ['Paid 50 thousand to Awan Steel for sariya bank transfer yesterday', { amount: 50000, vendorId: 'v1', mode: 'bank', date: '2026-12-10', category: 'material', materialType: 'steel' }],
  ['paid fifty thousand rupees cash today for labour foundation', { amount: 50000, mode: 'cash', date: '2026-12-11', category: 'labour', phaseId: 'p1' }],
  ['1.5 lakh to Ismail Haroon', { amount: 150000, vendorId: 'v3' }],
  ['2 lakh 50 thousand brown structure', { amount: 250000, phaseId: 'p2' }],
  ['350 bags cement 500500 rupees', { amount: 500500, quantity: 350, unit: 'bag', category: 'material', materialType: 'cement' }],
  ['Rs 25,000 kharcha 3 days ago', { amount: 25000, date: '2026-12-08' }],
  ['5 december 12000 for bricks', { amount: 12000, date: '2026-12-05', materialType: 'bricks' }],
  ['۵۰ ہزار آج نقد', { amount: 50000, date: '2026-12-11', mode: 'cash' }],
  ['pachas hazar aaj cash', { amount: 50000, date: '2026-12-11', mode: 'cash' }],
  ['hello there', {}],
]

let failed = 0
for (const [text, want] of cases) {
  const got = parseVoicePayment(text, ctx)
  try {
    for (const [k, v] of Object.entries(want)) assert.equal((got as Record<string, unknown>)[k], v, `${k}`)
    console.log('ok  ', text)
  } catch (e) {
    failed++
    console.log('FAIL', text, '\n     ', (e as Error).message, JSON.stringify(got))
  }
}
if (!Object.keys(parseVoicePayment('hello there', ctx)).every((k) => k === 'purpose')) { failed++; console.log('FAIL nothing-case') }
process.exit(failed ? 1 : 0)
