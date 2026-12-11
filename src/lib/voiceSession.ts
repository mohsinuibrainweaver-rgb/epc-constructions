// The rules around speaking a payment that are not about the words themselves: joining what was said across pauses, what to do when
// the speech service stops or fails, what is still missing before the payment can be saved, and keeping an unfinished voice note on
// this phone so a call, a reload or leaving the page does not lose it. Kept free of the screen so it can be tested on its own.

import type { Key } from '../i18n/en'
import type { VoiceParsed } from './voicePayment'

// ---------- what was said ----------

/** Joins a new piece of speech to what was said before, with one space and without repeating the same words twice in a row. */
export function appendTranscript(before: string, piece: string): string {
  const a = before.trim()
  const b = piece.trim()
  if (!b) return a
  if (!a) return b
  // Some phones send the whole sentence again when the service restarts: "paid fifty" then "paid fifty thousand".
  if (b.toLowerCase().startsWith(a.toLowerCase())) return b
  if (a.toLowerCase().endsWith(b.toLowerCase())) return a
  return `${a} ${b}`
}

// ---------- failures ----------

export interface SpeechProblem {
  /** The plain-language message to show. */
  message: Key
  /** True when trying the microphone again can help; false when the person has to change something first. */
  canRetry: boolean
  /** True when the words typed by hand are the way forward (no microphone, offline, no permission). */
  suggestTyping: boolean
}

/** Turns the speech service's error code into a plain message and the next step. Unknown codes get the general message. */
export function speechProblem(code: string): SpeechProblem {
  switch (code) {
    case 'not-allowed':
    case 'service-not-allowed':
      return { message: 'voice.denied', canRetry: false, suggestTyping: true }
    case 'audio-capture':
      return { message: 'voice.micMissing', canRetry: false, suggestTyping: true }
    case 'language-not-supported':
      return { message: 'voice.langNo', canRetry: false, suggestTyping: true }
    case 'network':
      return { message: 'voice.network', canRetry: true, suggestTyping: true }
    case 'no-speech':
      return { message: 'voice.noSpeech', canRetry: true, suggestTyping: false }
    default:
      return { message: 'voice.stopped', canRetry: true, suggestTyping: true }
  }
}

/** Codes that mean "nothing was wrong, it was only stopped" (the person tapped stop, or the app asked it to). */
export const isQuietStop = (code: string): boolean => code === 'aborted'

/**
 * The speech service ends by itself after a long pause or a minute or so. While the person has not tapped stop, it is started again,
 * a few times, so a breath between two sentences does not end the note. A real failure (permission, no microphone, language) is never retried.
 */
export function shouldRestart(state: { wantListening: boolean; restarts: number; failed: boolean }, max = 4): boolean {
  return state.wantListening && !state.failed && state.restarts < max
}

// ---------- what is still missing ----------

export type Missing = 'amount' | 'purpose'

/** What the payment cannot be saved without, that the spoken words did not give. */
export function missingFields(p: VoiceParsed | undefined): Missing[] {
  const out: Missing[] = []
  if (!p || !p.amount || p.amount <= 0) out.push('amount')
  if (!p || !p.purpose?.trim()) out.push('purpose')
  return out
}

// ---------- an unfinished voice note ----------

export interface VoiceDraft {
  transcript: string
  savedAt: number
}

const DAY = 24 * 60 * 60 * 1000
const keyOf = (projectId: string): string => `epc.voiceDraft.${projectId}`

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
const browserStore = (): Store | undefined => {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage
  } catch {
    return undefined // private mode or blocked storage: the note is simply not kept
  }
}

/** Keeps what was said so far. An empty text removes the draft. Never throws: a full or blocked store must not break recording. */
export function saveVoiceDraft(projectId: string, transcript: string, store: Store | undefined = browserStore(), at = Date.now()): void {
  if (!store) return
  try {
    if (!transcript.trim()) store.removeItem(keyOf(projectId))
    else store.setItem(keyOf(projectId), JSON.stringify({ transcript, savedAt: at } satisfies VoiceDraft))
  } catch {
    /* storage full or blocked */
  }
}

/** The unfinished voice note of this project, if there is one that is less than a day old. */
export function loadVoiceDraft(projectId: string, store: Store | undefined = browserStore(), at = Date.now()): VoiceDraft | undefined {
  if (!store) return undefined
  try {
    const raw = store.getItem(keyOf(projectId))
    if (!raw) return undefined
    const d = JSON.parse(raw) as Partial<VoiceDraft>
    if (typeof d.transcript !== 'string' || !d.transcript.trim() || typeof d.savedAt !== 'number') return undefined
    if (at - d.savedAt > DAY) {
      store.removeItem(keyOf(projectId))
      return undefined
    }
    return { transcript: d.transcript, savedAt: d.savedAt }
  } catch {
    return undefined
  }
}

export const clearVoiceDraft = (projectId: string, store: Store | undefined = browserStore()): void => {
  try {
    store?.removeItem(keyOf(projectId))
  } catch {
    /* nothing to do */
  }
}
