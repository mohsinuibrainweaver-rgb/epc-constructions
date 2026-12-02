import { useRef, useState, type FormEvent } from 'react'
import { ArrowLeft } from 'lucide-react'
import { useApp } from '@/app/AppContext'
import { Field } from '@/components/common'
import { AuthSubmit } from '@/components/AuthSubmit'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { markPasswordRecoveryRequested, supabase } from '@/sync/supabase'

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/**
 * Requests Supabase's built-in recovery email. This deliberately does not say whether
 * the address has an account. The link opens the isolated /reset-password flow, so
 * following it cannot sign the main app (or another open tab) in.
 */
export function ForgotPassword({ initialEmail, onBack }: { initialEmail: string; onBack: () => void }) {
  const { t } = useApp()
  const [email, setEmail] = useState(initialEmail)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [sent, setSent] = useState(false)
  const emailRef = useRef<HTMLInputElement>(null)

  const submit = async (ev: FormEvent) => {
    ev.preventDefault()
    setError('')
    setSent(false)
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
    const target = new URL('/reset-password', window.location.origin)
    target.searchParams.set('recovery', '1')
    const invite = new URLSearchParams(window.location.search).get('invite')
    if (invite) target.searchParams.set('invite', invite)
    const { error: requestError } = await supabase.auth.resetPasswordForEmail(address, {
      redirectTo: target.toString(),
    })
    setBusy(false)

    if (requestError) {
      setError(/rate limit|security purposes/i.test(requestError.message) ? t('fp.wait', { time: '1:00' }) : requestError.message)
      return
    }
    markPasswordRecoveryRequested()
    // Supabase intentionally returns success for unknown addresses too.
    setSent(true)
  }

  return (
    <section className="grid w-full gap-5">
      <div className="grid gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">{t('auth.forgotTitle')}</h1>
        <p className="text-muted-foreground">{t('auth.forgotBody')}</p>
      </div>

      <form className="grid gap-4" onSubmit={(e) => void submit(e)} noValidate>
        <Field label={t('auth.email')} error={error || undefined}>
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
              setSent(false)
            }}
          />
        </Field>
        {sent && (
          <p role="status" className="rounded-xl bg-info-soft p-3 text-sm font-semibold text-info">
            {t('auth.resetSent')}
          </p>
        )}
        <AuthSubmit busy={busy}>{t('auth.sendReset')}</AuthSubmit>
      </form>

      <Button type="button" variant="link" className="h-9 justify-self-center px-0 max-sm:px-0" onClick={onBack}>
        <ArrowLeft aria-hidden className="rtl:rotate-180" />
        {t('auth.backToSignIn')}
      </Button>
    </section>
  )
}
