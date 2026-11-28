import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { ArrowLeft } from 'lucide-react'
import { useApp } from '@/app/AppContext'
import { Field } from '@/components/common'
import { AuthSubmit } from '@/components/AuthSubmit'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ConfirmStatus, PasswordInput, PasswordStrength } from '@/components/PasswordFields'
import { checkPassword } from '@/lib/password'
import { supabase } from '@/sync/supabase'
import {
  CODE_LENGTH, clock, digitsOnly, forgetReset, minutesFor, recallReset, rememberReset, requestCode, resetPassword, verifyCode, RESEND_SECONDS,
} from '@/auth/passwordReset'

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

type Step = 'email' | 'code' | 'password'

/**
 * Forgot password: email, then the 4-digit code from the email, then a new password. Shown inside the sign-in card.
 * Nothing here says whether an email has an account. The code and the reset token live only in this component's memory;
 * only the email and the time the code was sent are remembered (see recallReset), so a phone that reloads the app while the
 * person reads their email comes back to the code step.
 */
export function ForgotPassword({ initialEmail, onBack, onDone }: { initialEmail: string; onBack: () => void; onDone: (email: string) => void }) {
  const { t, lang } = useApp()
  const remembered = useRef(recallReset()).current
  const [step, setStep] = useState<Step>(remembered ? 'code' : 'email')
  const [email, setEmail] = useState(remembered?.email ?? initialEmail)
  const [code, setCode] = useState('')
  const [token, setToken] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [confirmTouched, setConfirmTouched] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [confirmError, setConfirmError] = useState('')
  const [status, setStatus] = useState('')
  // When the last code was sent and how long to wait before asking for another.
  const [sentAt, setSentAt] = useState(remembered?.sentAt ?? 0)
  const [cooldown, setCooldown] = useState(remembered?.cooldown ?? RESEND_SECONDS)
  const [now, setNow] = useState(() => Date.now())
  const emailRef = useRef<HTMLInputElement>(null)
  const codeRef = useRef<HTMLInputElement>(null)
  const passRef = useRef<HTMLInputElement>(null)
  const uid = useId()
  const strengthId = `${uid}-strength`
  const confirmStatusId = `${uid}-confirm-status`
  const check = checkPassword(password)
  const confirmState: 'idle' | 'match' | 'mismatch' =
    confirm === '' ? 'idle' : confirm === password ? 'match' : confirmTouched || confirm.length >= password.length ? 'mismatch' : 'idle'
  const remaining = Math.max(0, cooldown - (now - sentAt) / 1000)

  // Count down while waiting for the next code.
  useEffect(() => {
    if (step !== 'code' || remaining <= 0) return
    const id = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(id)
  }, [step, remaining <= 0]) // eslint-disable-line react-hooks/exhaustive-deps

  // Move focus to the first field of each step, so a keyboard or screen-reader user lands on it.
  useEffect(() => {
    const target = step === 'email' ? emailRef : step === 'code' ? codeRef : passRef
    requestAnimationFrame(() => target.current?.focus())
  }, [step])

  /** Words for an answer that stops the person, or '' when it does not. */
  const problem = (kind: string, retryAfter = 0): string => {
    if (kind === 'offline') return t('fp.offline')
    if (kind === 'unavailable') return t('fp.unavailable')
    if (kind === 'wait') return t('fp.wait', { time: clock(retryAfter) })
    if (kind === 'limited') {
      const minutes = minutesFor(retryAfter)
      return minutes >= 120 ? t('fp.limitedHours', { n: Math.ceil(minutes / 60) }) : t('fp.limitedMinutes', { n: minutes })
    }
    if (kind === 'failed') return t('fp.failed')
    return ''
  }

  const send = useCallback(
    async (resend: boolean) => {
      setError('')
      setStatus('')
      const address = email.trim()
      if (!EMAIL.test(address)) {
        setError(t('auth.invalidEmail'))
        emailRef.current?.focus()
        return
      }
      if (!navigator.onLine) {
        setError(t('fp.offline'))
        return
      }
      if (!supabase) return
      setBusy(true)
      const res = await requestCode(supabase, address, lang)
      setBusy(false)
      if (res.kind === 'sent' || res.kind === 'wait') {
        // "wait" means a code went out less than a minute ago, so the person can simply carry on with that one.
        const wait = res.retryAfter
        const sent = res.kind === 'sent' ? Date.now() : Date.now() - (RESEND_SECONDS - wait) * 1000
        setSentAt(sent)
        setCooldown(RESEND_SECONDS)
        setNow(Date.now())
        rememberReset({ email: address, sentAt: sent, cooldown: RESEND_SECONDS })
        setCode('')
        setStep('code')
        if (resend && res.kind === 'sent') setStatus(t('fp.resent'))
        if (resend && res.kind === 'wait') setError(t('fp.wait', { time: clock(wait) }))
        if (resend) requestAnimationFrame(() => codeRef.current?.focus())
        return
      }
      if (res.kind === 'email') setError(t('auth.invalidEmail'))
      else setError(problem(res.kind, 'retryAfter' in res ? res.retryAfter : 0))
    },
    [email, lang, t], // eslint-disable-line react-hooks/exhaustive-deps
  )

  const check4 = async (value: string) => {
    setError('')
    setStatus('')
    if (value.length !== CODE_LENGTH) {
      setError(t('fp.codeShort'))
      codeRef.current?.focus()
      return
    }
    if (!navigator.onLine) {
      setError(t('fp.offline'))
      return
    }
    if (!supabase) return
    setBusy(true)
    const res = await verifyCode(supabase, email, value)
    setBusy(false)
    if (res.kind === 'ok') {
      forgetReset()
      setToken(res.token)
      setCode('')
      setStep('password')
      return
    }
    setCode('')
    if (res.kind === 'wrong') setError(t('fp.codeWrong'))
    else if (res.kind === 'locked') setError(t('fp.codeLocked'))
    else if (res.kind === 'expired') setError(t('fp.codeExpired'))
    else setError(problem(res.kind, 'retryAfter' in res ? res.retryAfter : 0))
    requestAnimationFrame(() => codeRef.current?.focus())
  }

  const submitEmail = (ev: FormEvent) => {
    ev.preventDefault()
    void send(false)
  }
  const submitCode = (ev: FormEvent) => {
    ev.preventDefault()
    void check4(code)
  }
  const submitPassword = async (ev: FormEvent) => {
    ev.preventDefault()
    setError('')
    setConfirmError('')
    if (!check.ok || check.common) {
      setError(t('auth.passwordWeak'))
      passRef.current?.focus()
      return
    }
    if (!confirm || confirm !== password) {
      setConfirmTouched(true)
      setConfirmError(confirm ? t('auth.confirmMismatch') : t('auth.confirmRequired'))
      return
    }
    if (!navigator.onLine) {
      setError(t('fp.offline'))
      return
    }
    if (!supabase) return
    setBusy(true)
    const res = await resetPassword(supabase, email, token, password, lang)
    setBusy(false)
    if (res.kind === 'ok') {
      setToken('')
      onDone(email.trim())
      return
    }
    if (res.kind === 'weak' || res.kind === 'short') {
      setError(t('fp.passWeak'))
      passRef.current?.focus()
    } else if (res.kind === 'token') {
      // The ten minutes ran out or the code was already used: a new code is needed.
      setToken('')
      setPassword('')
      setConfirm('')
      setSentAt(0)
      setStep('code')
      setError(t('fp.tokenGone'))
    } else setError(problem(res.kind))
  }

  const changeEmail = () => {
    forgetReset()
    setCode('')
    setError('')
    setStatus('')
    setStep('email')
  }

  const number = step === 'email' ? 1 : step === 'code' ? 2 : 3
  const title = step === 'email' ? t('fp.emailTitle') : step === 'code' ? t('fp.codeTitle') : t('fp.passTitle')
  const intro = step === 'email' ? t('fp.emailIntro') : step === 'code' ? t('fp.codeIntro') : t('fp.passIntro')

  return (
    <div className="grid w-full gap-5">
      <div className="grid gap-2">
        <p className="text-sm font-semibold text-muted-foreground">{t('fp.step', { n: number })}</p>
        <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
        <p className="text-muted-foreground">{intro}</p>
        {step === 'code' && (
          <p dir="ltr" className="break-all text-start font-semibold rtl:text-right">
            {email.trim()}
          </p>
        )}
      </div>

      {step === 'email' && (
        <form className="grid gap-4" onSubmit={submitEmail} noValidate>
          <Field label={t('auth.email')} error={error}>
            <Input
              ref={emailRef}
              placeholder={t('ph.email')}
              type="email"
              inputMode="email"
              autoComplete="email"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value)
                setError('')
              }}
            />
          </Field>
          <AuthSubmit busy={busy}>{t('fp.sendCode')}</AuthSubmit>
        </form>
      )}

      {step === 'code' && (
        <form className="grid gap-4" onSubmit={submitCode} noValidate>
          <Field label={t('fp.codeLabel')} hint={t('fp.codeHint')} error={error}>
            <Input
              ref={codeRef}
              // Digits always read left to right; the Urdu placeholder follows the page direction.
              dir={code ? 'ltr' : undefined}
              placeholder={t('ph.code')}
              inputMode="numeric"
              pattern="[0-9]*"
              autoComplete="one-time-code"
              enterKeyHint="go"
              spellCheck={false}
              className="tabular h-14 text-center text-2xl font-semibold tracking-[0.5em] ps-[0.5em] placeholder:text-base placeholder:font-normal placeholder:tracking-normal"
              value={code}
              disabled={busy}
              onChange={(e) => {
                const next = digitsOnly(e.target.value)
                setCode(next)
                setError('')
                setStatus('')
                // Checked as soon as the last digit lands (typed, pasted or filled in by the phone).
                if (next.length === CODE_LENGTH) void check4(next)
              }}
            />
          </Field>
          {status && (
            <p role="status" className="rounded-xl bg-info-soft p-3 text-sm font-semibold text-info">
              {status}
            </p>
          )}
          <AuthSubmit busy={busy}>{t('fp.verify')}</AuthSubmit>
          <div className="flex flex-col items-center gap-1 text-center text-sm min-[22rem]:flex-row min-[22rem]:flex-wrap min-[22rem]:justify-center min-[22rem]:gap-x-3">
            {remaining > 0 ? (
              <p className="text-muted-foreground tabular">{t('fp.resendIn', { time: clock(remaining) })}</p>
            ) : (
              <Button type="button" variant="link" className="h-9 px-0 max-sm:px-0" disabled={busy} onClick={() => void send(true)}>
                {t('fp.resend')}
              </Button>
            )}
            <span aria-hidden="true" className="hidden h-4 w-px bg-border min-[22rem]:block" />
            <Button type="button" variant="link" className="h-9 px-0 max-sm:px-0" disabled={busy} onClick={changeEmail}>
              {t('fp.changeEmail')}
            </Button>
          </div>
        </form>
      )}

      {step === 'password' && (
        <form className="grid gap-4" onSubmit={(e) => void submitPassword(e)} noValidate>
          <Field label={t('set.pw.new')} error={error || undefined}>
            <PasswordInput
              ref={passRef}
              placeholder={t('ph.passwordNew')}
              autoComplete="new-password"
              describedBy={strengthId}
              value={password}
              onChange={(e) => {
                setPassword(e.target.value)
                setError('')
              }}
            />
          </Field>
          <PasswordStrength id={strengthId} check={check} />
          <div className="grid gap-1.5">
            <Field label={t('auth.confirmPassword')} error={confirmError || undefined}>
              <PasswordInput
                placeholder={t('ph.passwordRepeat')}
                autoComplete="new-password"
                describedBy={confirmStatusId}
                value={confirm}
                onChange={(e) => {
                  setConfirm(e.target.value)
                  setConfirmError('')
                }}
                onBlur={() => setConfirmTouched(true)}
              />
            </Field>
            <ConfirmStatus id={confirmStatusId} state={confirmError ? 'idle' : confirmState} />
          </div>
          <AuthSubmit busy={busy}>{t('fp.passSave')}</AuthSubmit>
        </form>
      )}

      <Button type="button" variant="link" className="h-9 justify-self-center px-0 max-sm:px-0" onClick={onBack}>
        <ArrowLeft aria-hidden className="rtl:rotate-180" />
        {t('fp.back')}
      </Button>
    </div>
  )
}
