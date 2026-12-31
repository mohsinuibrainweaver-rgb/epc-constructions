import { useCallback, useEffect, useRef, useState } from 'react'
import { Check, Mic, Pencil, Play, RotateCcw, Square, Volume2 } from 'lucide-react'
import { useApp } from '@/app/AppContext'
import { ViewTabs } from '@/components/ui/tabs'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { formatDate, money, todayISO } from '@/lib/format'
import { hasVoiceFields, parseVoicePayment, type VoiceParsed } from '@/lib/voicePayment'
import { appendTranscript, clearVoiceDraft, isQuietStop, loadVoiceDraft, missingFields, saveVoiceDraft, shouldRestart, speechProblem, type VoiceDraft } from '@/lib/voiceSession'
import type { Key } from '@/i18n/en'
import { cn } from '@/lib/utils'

// The browser's speech recognition (Chrome, Edge and Safari). Chrome sends the sound to its own service, so it needs a connection.
interface RecognitionEvent {
  resultIndex: number
  results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }>
}
interface Recognition {
  lang: string
  continuous: boolean
  interimResults: boolean
  onresult: ((e: RecognitionEvent) => void) | null
  onerror: ((e: { error: string }) => void) | null
  onend: (() => void) | null
  onaudiostart: (() => void) | null
  start: () => void
  stop: () => void
  abort: () => void
}
type RecognitionCtor = new () => Recognition
const ctor = (): RecognitionCtor | undefined => {
  if (typeof window === 'undefined') return undefined
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor }
  return w.SpeechRecognition ?? w.webkitSpeechRecognition
}

type Status = 'idle' | 'connecting' | 'listening' | 'paused' | 'review'

function recognitionRestartLimit(): number {
  const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  return isIOS ? 0 : 4
}

/**
 * Add a payment by speaking it (or typing it in a sentence). The words are turned into the form's fields (lib/voicePayment.ts) and handed to
 * the form. Nothing is saved from here: the person reads the form, and the form asks "Is this right?" before it saves a voice-filled payment.
 *
 * Built for people who may not read much and may be interrupted: a big labelled button, one clear state at a time, words kept on the phone
 * until the payment is saved, a pause never ends the note, and every failure says in plain words what to do next.
 */
export function VoicePayment({
  projectId,
  vendors,
  phases,
  onApply,
}: {
  projectId: string
  vendors: { id: string; name: string }[]
  phases: { id: string; name: string }[]
  onApply: (parsed: VoiceParsed) => void
}) {
  const { t, lang } = useApp()
  const Speech = ctor()
  const [speak, setSpeak] = useState<'en' | 'ur'>(lang === 'ur' ? 'ur' : 'en')
  const [status, setStatus] = useState<Status>('idle')
  const [base, setBase] = useState('') // what was said in earlier stretches, and what the person typed or fixed
  const [live, setLive] = useState('') // the stretch being spoken now
  const [message, setMessage] = useState<Key | ''>('')
  const [typing, setTyping] = useState(!Speech)
  const [parsed, setParsed] = useState<VoiceParsed>()
  const [draft, setDraft] = useState<VoiceDraft | undefined>(() => loadVoiceDraft(projectId))
  const [reading, setReading] = useState(false)

  const rec = useRef<Recognition | undefined>(undefined)
  const baseRef = useRef('')
  const liveRef = useRef('')
  const want = useRef(false) // the person has not tapped Stop
  const restarts = useRef(0)
  const failed = useRef(false)
  const interrupted = useRef(false)
  const failure = useRef<Key | ''>('') // why listening stopped, so checking the words does not hide it
  const alive = useRef(true)
  const ctx = useRef({ vendors, phases })
  ctx.current = { vendors, phases }
  // Recognition callbacks outlive the render that made them, so they must reach the form's latest handler, not the one from when listening began.
  const apply = useRef(onApply)
  apply.current = onApply

  const said = appendTranscript(base, live)

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      want.current = false
      const active = rec.current
      rec.current = undefined
      active?.abort()
      if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel()
    }
  }, [])

  const setBoth = (nextBase: string, nextLive = '') => {
    baseRef.current = nextBase
    liveRef.current = nextLive
    setBase(nextBase)
    setLive(nextLive)
  }

  /** Reads the words, fills the form from them, and says what is still missing. */
  const check = useCallback(
    (text: string) => {
      const result = parseVoicePayment(text, { ...ctx.current, today: todayISO() })
      if (!hasVoiceFields(result)) {
        setParsed(undefined)
        setMessage('voice.nothing')
        return
      }
      setParsed(result)
      setMessage(missingFields(result).length ? 'voice.unclear' : '')
      apply.current(result)
    },
    [],
  )

  /** The stretch of speech is over: keep it, and either listen again (a long pause) or move on to checking. */
  const settle = () => {
    const all = appendTranscript(baseRef.current, liveRef.current)
    setBoth(all)
    saveVoiceDraft(projectId, all)
    if (shouldRestart({ wantListening: want.current, restarts: restarts.current, failed: failed.current }, recognitionRestartLimit())) {
      restarts.current++
      begin()
      return
    }
    want.current = false
    if (interrupted.current) {
      interrupted.current = false
      setStatus('paused')
      if (all.trim()) check(all)
      setMessage('voice.paused') // after check(), which sets its own message
      return
    }
    if (!all.trim()) {
      setStatus('idle')
      setMessage((m) => m || 'voice.noSpeech')
      return
    }
    setStatus('review')
    check(all)
    if (failure.current) setMessage(failure.current)
  }

  const begin = () => {
    if (!Speech) return
    const r = new Speech()
    // Pakistani English hears "Awan Steel" and "sariya" better than US English; Urdu returns Urdu script.
    r.lang = speak === 'ur' ? 'ur-PK' : 'en-PK'
    // On iOS, let recognition end after the utterance and start the next session from a tap.
    r.continuous = recognitionRestartLimit() > 0
    r.interimResults = true
    r.onaudiostart = () => {
      if (rec.current === r && want.current) setStatus('listening')
    }
    r.onresult = (e) => {
      if (rec.current !== r) return
      let line = ''
      for (let i = 0; i < e.results.length; i++) line += (i ? ' ' : '') + e.results[i][0].transcript
      liveRef.current = line
      if (alive.current) setLive(line)
      saveVoiceDraft(projectId, appendTranscript(baseRef.current, line))
    }
    r.onerror = (e) => {
      if (rec.current !== r) return
      if (isQuietStop(e.error)) return
      const problem = speechProblem(e.error)
      // "No speech" is only a long silence: listening can go on. Anything else is a real failure, so it is not retried by itself.
      if (e.error !== 'no-speech') failed.current = true
      failure.current = problem.message
      if (alive.current) setMessage(problem.message)
      if (problem.suggestTyping && alive.current) setTyping(true)
    }
    r.onend = () => {
      if (rec.current !== r) return
      rec.current = undefined
      if (alive.current) settle()
    }
    rec.current = r
    setStatus('connecting')
    try {
      r.start()
    } catch {
      rec.current = undefined
      failed.current = true
      want.current = false
      setStatus('idle')
      setMessage('voice.stopped')
      setTyping(true)
    }
  }

  /** Starts listening. `more` keeps what was said before (add to the note); otherwise it starts a new note. */
  const listen = (more: boolean) => {
    if (!Speech) return
    const previous = rec.current
    rec.current = undefined
    previous?.abort()
    if (!more) {
      setBoth('')
      setParsed(undefined)
      clearVoiceDraft(projectId)
    } else setBoth(appendTranscript(baseRef.current, liveRef.current))
    setDraft(undefined)
    setMessage('')
    want.current = true
    restarts.current = 0
    failed.current = false
    failure.current = ''
    interrupted.current = false
    begin()
  }

  const stop = () => {
    want.current = false
    rec.current?.stop()
  }

  // A call, a switch to another app or a locked screen: keep what was said so far and say so, instead of losing it.
  useEffect(() => {
    const away = () => {
      if (document.visibilityState !== 'hidden' || !want.current) return
      interrupted.current = true
      want.current = false
      saveVoiceDraft(projectId, appendTranscript(baseRef.current, liveRef.current))
      rec.current?.stop()
    }
    document.addEventListener('visibilitychange', away)
    return () => document.removeEventListener('visibilitychange', away)
  }, [projectId])

  const edit = (value: string) => {
    setBoth(value)
    saveVoiceDraft(projectId, value)
  }
  const startOver = () => {
    want.current = false
    const previous = rec.current
    rec.current = undefined
    previous?.abort()
    setBoth('')
    setParsed(undefined)
    setMessage('')
    setStatus('idle')
    clearVoiceDraft(projectId)
  }
  const useDraft = () => {
    if (!draft) return
    setBoth(draft.transcript)
    setDraft(undefined)
    setStatus('review')
    check(draft.transcript)
  }
  const discardDraft = () => {
    clearVoiceDraft(projectId)
    setDraft(undefined)
  }
  const typeIt = () => {
    setTyping(true)
    if (status === 'idle') setStatus('review')
  }

  // What was understood, as short lines (also read out loud).
  const lines: { label: string; value: string }[] = []
  if (parsed) {
    if (parsed.amount !== undefined) lines.push({ label: t('pay.amount'), value: money(parsed.amount) })
    if (parsed.vendorName) lines.push({ label: t('pay.vendor'), value: parsed.vendorName })
    if (parsed.purpose) lines.push({ label: t('pay.purpose'), value: parsed.purpose })
    if (parsed.quantity !== undefined && parsed.unit) lines.push({ label: t('mat.quantity'), value: `${parsed.quantity} ${t(`unit.${parsed.unit}` as Key)}` })
    if (parsed.phaseName) lines.push({ label: t('pay.phase'), value: parsed.phaseName })
    if (parsed.category) lines.push({ label: t('pay.category'), value: t(`cat.${parsed.category}` as Key) })
    if (parsed.mode) lines.push({ label: t('pay.mode'), value: t(parsed.mode === 'cash' ? 'mode.cash' : 'mode.bank') })
    if (parsed.date) lines.push({ label: t('pay.date'), value: formatDate(parsed.date, lang) })
  }
  const missing = status === 'review' || status === 'paused' ? missingFields(parsed) : []

  const canSpeakAloud = typeof speechSynthesis !== 'undefined' && typeof SpeechSynthesisUtterance !== 'undefined'
  const readOut = () => {
    if (!canSpeakAloud) return
    if (reading) {
      speechSynthesis.cancel()
      setReading(false)
      return
    }
    const u = new SpeechSynthesisUtterance(lines.map((l) => `${l.label}: ${l.value}`).join('. '))
    u.lang = lang === 'ur' ? 'ur-PK' : 'en-US'
    u.onend = () => alive.current && setReading(false)
    u.onerror = () => alive.current && setReading(false)
    setReading(true)
    speechSynthesis.speak(u)
  }

  const listening = status === 'connecting' || status === 'listening'
  const stateLabel = { idle: t('voice.state.ready'), connecting: t('voice.connecting'), listening: t('voice.state.listening'), paused: t('voice.state.paused'), review: t('voice.state.check') }[status]
  const showEditor = typing || status === 'review' || status === 'paused'
  const problem = message === 'voice.unclear' || message === 'voice.nothing' ? 'warn' : message === 'voice.paused' ? 'info' : 'warn'

  return (
    <section aria-labelledby="voice-title" className="grid gap-4 rounded-xl border bg-card p-4 shadow-sm sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <div className="flex items-center gap-2.5">
          <h2 id="voice-title" className="text-lg font-semibold">
            {t('voice.title')}
          </h2>
          <span
            className={cn(
              'rounded-full px-2.5 py-1 text-xs font-bold',
              listening ? 'bg-destructive text-white' : status === 'paused' ? 'bg-warning-soft text-warning' : status === 'review' ? 'bg-success-soft text-success' : 'bg-muted text-foreground/80',
            )}
          >
            {stateLabel}
          </span>
        </div>
        {Speech && (
          <ViewTabs
            label={t('voice.lang')}
            value={speak}
            onValueChange={(v) => !listening && setSpeak(v as 'en' | 'ur')}
            tabs={[
              { value: 'en', label: 'English' },
              { value: 'ur', label: 'اردو', lang: 'ur' },
            ]}
          />
        )}
      </div>

      {draft && status === 'idle' && !said && (
        <div role="status" className="grid gap-2 rounded-xl border border-warning/40 bg-warning-soft p-3">
          <p className="text-base font-semibold text-warning">{t('voice.draftFound')}</p>
          <p dir="auto" className="text-sm">
            “{draft.transcript}”
          </p>
          <div className="grid grid-cols-2 gap-2">
            <Button type="button" className="h-12 text-base" onClick={useDraft}>
              <Play aria-hidden="true" />
              {t('voice.draftContinue')}
            </Button>
            <Button type="button" variant="outline" className="h-12 text-base" onClick={discardDraft}>
              {t('voice.draftDiscard')}
            </Button>
          </div>
        </div>
      )}

      {Speech ? (
        <Button
          type="button"
          size="lg"
          aria-pressed={listening}
          onClick={listening ? stop : () => listen(status === 'paused')}
          className={cn('relative h-16 w-full gap-3 rounded-2xl text-lg font-bold', listening && 'bg-destructive text-white hover:bg-destructive/90')}
        >
          {listening && <span aria-hidden="true" className="absolute inset-0 animate-pulse rounded-2xl bg-white/10 motion-reduce:animate-none" />}
          {listening ? <Square aria-hidden="true" className="relative size-6 fill-current" /> : <Mic aria-hidden="true" className="relative size-7" />}
          <span className="relative">{listening ? t('voice.stop') : status === 'paused' ? t('voice.continue') : t('voice.start')}</span>
        </Button>
      ) : (
        <p role="status" className="rounded-xl bg-muted p-3 text-sm">
          {t('voice.typeOnly')}
        </p>
      )}

      <p className="text-sm text-muted-foreground" aria-live="polite">
        {status === 'listening' ? t('voice.speakNow') : status === 'idle' && !message ? t('voice.hint') : ''}
      </p>

      {message && (
        <p
          role={message === 'voice.paused' ? 'status' : 'alert'}
          className={cn('rounded-xl p-3 text-base font-semibold', problem === 'info' ? 'bg-info-soft text-info' : 'bg-warning-soft text-warning')}
        >
          {t(message)}
        </p>
      )}

      {(listening || showEditor) && (
        <div className="grid gap-2">
          <label htmlFor="voice-words" className="text-sm font-semibold">
            {typing && !said ? t('voice.typeHint') : t('voice.fixLabel')}
          </label>
          <Textarea
            id="voice-words"
            dir="auto"
            rows={3}
            className="text-base"
            readOnly={listening}
            value={said}
            placeholder={t('voice.hint')}
            onChange={(e) => edit(e.target.value)}
          />
          {!listening && (
            <Button type="button" variant="outline" className="h-12 w-full text-base" disabled={!said.trim()} onClick={() => check(said)}>
              <Check aria-hidden="true" />
              {parsed ? t('voice.checkAgain') : t('voice.check')}
            </Button>
          )}
        </div>
      )}

      {lines.length > 0 && !listening && (
        <ul className="grid gap-1.5 rounded-xl bg-muted/60 p-3" aria-label={t('voice.state.check')}>
          {lines.map((l) => (
            <li key={l.label} className="flex flex-wrap items-baseline justify-between gap-x-3 text-base">
              <span className="text-muted-foreground">{l.label}</span>
              <span className="font-bold">{l.value}</span>
            </li>
          ))}
        </ul>
      )}

      {missing.length > 0 && !listening && (
        <p role="status" className="rounded-xl border border-warning/50 bg-warning-soft p-3 text-base font-semibold text-warning">
          {t('voice.needed')}: {missing.map((m) => t(`voice.need.${m}` as Key)).join(', ')}
        </p>
      )}

      {!listening && (said || status === 'idle') && (
        <div className="grid gap-2 sm:grid-cols-2">
          {Speech && said.trim() && (
            <Button type="button" variant="outline" className="h-12 text-base" onClick={() => listen(true)}>
              <Mic aria-hidden="true" />
              {t('voice.more')}
            </Button>
          )}
          {canSpeakAloud && lines.length > 0 && (
            <Button type="button" variant="outline" className="h-12 text-base" onClick={readOut} aria-pressed={reading}>
              <Volume2 aria-hidden="true" />
              {reading ? t('voice.listenStop') : t('voice.listen')}
            </Button>
          )}
          {!typing && (
            <Button type="button" variant="outline" className="h-12 text-base" onClick={typeIt}>
              <Pencil aria-hidden="true" />
              {t('voice.type')}
            </Button>
          )}
          {said.trim() && (
            <Button type="button" variant="ghost" className="h-12 text-base" onClick={startOver}>
              <RotateCcw aria-hidden="true" />
              {t('voice.startOver')}
            </Button>
          )}
        </div>
      )}
    </section>
  )
}
