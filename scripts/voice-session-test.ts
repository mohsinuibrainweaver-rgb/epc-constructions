// Checks the rules around speaking a payment: joining speech across pauses, plain messages for every failure, when listening restarts by
// itself, what is still missing before saving, and the unfinished voice note kept on the phone.
// Run: npx vite-node scripts/voice-session-test.ts
import assert from 'node:assert/strict'
import { appendTranscript, clearVoiceDraft, isQuietStop, loadVoiceDraft, missingFields, saveVoiceDraft, shouldRestart, speechProblem } from '../src/lib/voiceSession'

// 1. Joining what was said across pauses.
assert.equal(appendTranscript('', 'paid fifty thousand'), 'paid fifty thousand')
assert.equal(appendTranscript('paid fifty thousand', ''), 'paid fifty thousand')
assert.equal(appendTranscript('paid fifty thousand', 'to Awan Steel'), 'paid fifty thousand to Awan Steel')
assert.equal(appendTranscript('  paid fifty ', ' thousand '), 'paid fifty thousand')
// A phone that sends the whole sentence again after a restart does not double it.
assert.equal(appendTranscript('paid fifty', 'Paid fifty thousand'), 'Paid fifty thousand')
assert.equal(appendTranscript('paid fifty thousand', 'fifty thousand'), 'paid fifty thousand')

// 2. Every failure has a plain message and a next step.
assert.deepEqual(speechProblem('not-allowed'), { message: 'voice.denied', canRetry: false, suggestTyping: true })
assert.equal(speechProblem('service-not-allowed').message, 'voice.denied')
assert.equal(speechProblem('audio-capture').message, 'voice.micMissing')
assert.equal(speechProblem('language-not-supported').message, 'voice.langNo')
assert.deepEqual(speechProblem('network'), { message: 'voice.network', canRetry: true, suggestTyping: true })
assert.deepEqual(speechProblem('no-speech'), { message: 'voice.noSpeech', canRetry: true, suggestTyping: false })
assert.equal(speechProblem('something-new').message, 'voice.stopped')
assert.ok(isQuietStop('aborted') && !isQuietStop('network'))

// 3. Listening restarts by itself after a long pause, a few times, and never after a real failure or a tap on Stop.
assert.equal(shouldRestart({ wantListening: true, restarts: 0, failed: false }), true)
assert.equal(shouldRestart({ wantListening: true, restarts: 3, failed: false }), true)
assert.equal(shouldRestart({ wantListening: true, restarts: 4, failed: false }), false)
assert.equal(shouldRestart({ wantListening: false, restarts: 0, failed: false }), false)
assert.equal(shouldRestart({ wantListening: true, restarts: 0, failed: true }), false)

// 4. What the payment cannot be saved without.
assert.deepEqual(missingFields(undefined), ['amount', 'purpose'])
assert.deepEqual(missingFields({}), ['amount', 'purpose'])
assert.deepEqual(missingFields({ amount: 5000 }), ['purpose'])
assert.deepEqual(missingFields({ purpose: 'Cement' }), ['amount'])
assert.deepEqual(missingFields({ amount: 5000, purpose: '  ' }), ['purpose'])
assert.deepEqual(missingFields({ amount: 5000, purpose: 'Cement' }), [])
assert.deepEqual(missingFields({ amount: 0, purpose: 'Cement' }), ['amount'])

// 5. The unfinished voice note: kept, found again, expired after a day, removed when empty or cleared, never throws.
const mem = (): Storage & { data: Map<string, string> } => {
  const data = new Map<string, string>()
  return { data, getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k) } as never
}
const store = mem()
const t0 = 1_700_000_000_000
saveVoiceDraft('p1', 'paid fifty thousand', store, t0)
assert.deepEqual(loadVoiceDraft('p1', store, t0 + 60_000), { transcript: 'paid fifty thousand', savedAt: t0 })
assert.equal(loadVoiceDraft('p2', store, t0), undefined, 'another project has its own note')
// Saved again with more words: the latest wins.
saveVoiceDraft('p1', 'paid fifty thousand to Awan Steel', store, t0 + 1000)
assert.equal(loadVoiceDraft('p1', store, t0 + 2000)?.transcript, 'paid fifty thousand to Awan Steel')
// Older than a day: gone, and removed from the store.
assert.equal(loadVoiceDraft('p1', store, t0 + 1000 + 25 * 60 * 60 * 1000), undefined)
assert.equal(store.data.size, 0)
// Empty text removes the note; clearing removes it.
saveVoiceDraft('p1', 'hello', store, t0)
saveVoiceDraft('p1', '   ', store, t0)
assert.equal(loadVoiceDraft('p1', store, t0), undefined)
saveVoiceDraft('p1', 'hello', store, t0)
clearVoiceDraft('p1', store)
assert.equal(loadVoiceDraft('p1', store, t0), undefined)
// Damaged or odd data is ignored.
store.setItem('epc.voiceDraft.p1', '{not json')
assert.equal(loadVoiceDraft('p1', store, t0), undefined)
store.setItem('epc.voiceDraft.p1', JSON.stringify({ transcript: 5, savedAt: 'x' }))
assert.equal(loadVoiceDraft('p1', store, t0), undefined)
// A store that fails (full, blocked) must not break recording.
const broken = { getItem: () => { throw new Error('blocked') }, setItem: () => { throw new Error('full') }, removeItem: () => { throw new Error('blocked') } } as unknown as Storage
assert.doesNotThrow(() => saveVoiceDraft('p1', 'hello', broken))
assert.equal(loadVoiceDraft('p1', broken), undefined)
assert.doesNotThrow(() => clearVoiceDraft('p1', broken))

console.log('voice-session-test: all checks passed')
