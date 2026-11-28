import { useId, useRef, useState, type FormEvent } from 'react'
import { ArrowRight, Loader2, LogIn, UserPlus } from 'lucide-react'
import { BrandLogo } from '@/components/Brand'
import { useApp } from '@/app/AppContext'
import { Field } from '@/components/common'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { LanguageSwitcher } from '@/components/LanguageSwitcher'
import { ConfirmStatus, PasswordInput, PasswordStrength } from '@/components/PasswordFields'
import { checkPassword } from '@/lib/password'
import { supabase } from '@/sync/supabase'

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const MIN_PASSWORD = 6

/**
 * Email and password. Each person creates their own account once, then signs in on every phone.
 * Creating an account also asks for the name shown next to the payments they add and their role (who approves entries): those
 * two are kept on this device and in the account, so a second phone can pick them up.
 */
export function SignIn() {
  const { t } = useApp()
  const [mode, setMode] = useState<'signin' | 'create'>('signin')
  const create = mode === 'create'
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [confirmTouched, setConfirmTouched] = useState(false)
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState<{ name?: string; email?: string; password?: string; confirm?: string }>({})
  const [notice, setNotice] = useState('')
  const formRef = useRef<HTMLFormElement>(null)
  const uid = useId()
  const strengthId = `${uid}-strength`
  const confirmStatusId = `${uid}-confirm-status`
  const check = checkPassword(password)
  // Say "do not match" only when the person has typed as much as the password, or has left the field; a half-typed confirmation is not an error yet.
  const confirmState: 'idle' | 'match' | 'mismatch' =
    confirm === '' ? 'idle' : confirm === password ? 'match' : confirmTouched || confirm.length >= password.length ? 'mismatch' : 'idle'

  const switchMode = (m: string) => {
    setMode(m as 'signin' | 'create')
    setConfirm('')
    setConfirmTouched(false)
    setErrors({})
    setNotice('')
  }

  const submit = async (ev: FormEvent) => {
    ev.preventDefault()
    setNotice('')
    const next: typeof errors = {}
    if (create && !name.trim()) next.name = t('auth.nameRequired')
    if (!EMAIL.test(email.trim())) next.email = t('auth.invalidEmail')
    if (create) {
      if (!check.ok) next.password = t('auth.passwordWeak')
      if (!confirm) next.confirm = t('auth.confirmRequired')
      else if (confirm !== password) next.confirm = t('auth.confirmMismatch')
    } else if (password.length < MIN_PASSWORD) next.password = t('auth.passwordShort')
    setErrors(next)
    if (Object.keys(next).length > 0) {
      // Move focus to the first field that needs attention, so a keyboard or screen-reader user lands on it.
      requestAnimationFrame(() => formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus())
      return
    }
    if (!supabase) return

    setBusy(true)
    const creds = { email: email.trim(), password }
    if (create) {
      const { data, error } = await supabase.auth.signUp({ ...creds, options: { data: { name: name.trim() } } })
      if (error) setErrors({ password: error.message })
      // With "Confirm email" on, an email that already has an account comes back without an error and with no identities.
      else if (data.user && data.user.identities?.length === 0) setErrors({ email: t('auth.exists') })
      else {
        // With "Confirm email" on, no session comes back until the emailed link is used.
        if (!data.session) setNotice(t('auth.confirmEmail'))
      }
    } else {
      const { error } = await supabase.auth.signInWithPassword(creds)
      if (error) setErrors({ password: /invalid login/i.test(error.message) ? t('auth.wrongLogin') : error.message })
    }
    setBusy(false)
  }

  return (
    <main className="relative grid min-h-[calc(100dvh-2*var(--page-gap))] place-items-center auth-bg sm:rounded-2xl sm:border px-4 py-8 max-sm:pt-20">
      <LanguageSwitcher />
      <div className="grid w-full max-w-lg justify-items-start gap-5 auth-card p-6 sm:p-10">
        <BrandLogo className="h-auto w-[min(55%,9.5rem)] justify-self-center" alt={t('app.full')} />
        <Tabs value={mode} onValueChange={switchMode} className="w-full">
          <TabsList aria-label={t('auth.mode')} className="w-full">
            <TabsTrigger value="signin" className="flex-1 px-2 sm:px-4"><LogIn aria-hidden />{t('auth.signIn')}</TabsTrigger>
            <TabsTrigger value="create" className="flex-1 px-2 sm:px-4"><UserPlus aria-hidden />{t('auth.createAccount')}</TabsTrigger>
          </TabsList>
          <TabsContent value={mode} className="grid gap-5">
        <h1 className="text-3xl font-semibold tracking-tight">{create ? t('auth.createTitle') : t('auth.title')}</h1>

        <form ref={formRef} className="grid w-full gap-4" onSubmit={(e) => void submit(e)} noValidate>
          {create && (
            <Field label={t('set.name')} error={errors.name}>
              <Input autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />
            </Field>
          )}
          <Field label={t('auth.email')} error={errors.email}>
            <Input type="email" inputMode="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <Field label={t('auth.password')} error={errors.password}>
            <PasswordInput
              autoComplete={create ? 'new-password' : 'current-password'}
              describedBy={create ? strengthId : undefined}
              value={password}
              onChange={(e) => {
                setPassword(e.target.value)
                if (errors.password) setErrors((x) => ({ ...x, password: undefined }))
              }}
            />
          </Field>
          {create && <PasswordStrength id={strengthId} check={check} />}
          {create && (
            <div className="grid gap-1.5">
              <Field label={t('auth.confirmPassword')} error={errors.confirm}>
                <PasswordInput
                  autoComplete="new-password"
                  describedBy={confirmStatusId}
                  value={confirm}
                  onChange={(e) => {
                    setConfirm(e.target.value)
                    if (errors.confirm) setErrors((x) => ({ ...x, confirm: undefined }))
                  }}
                  onBlur={() => setConfirmTouched(true)}
                />
              </Field>
              <ConfirmStatus id={confirmStatusId} state={errors.confirm ? 'idle' : confirmState} />
            </div>
          )}
          {notice && (
            <p role="status" className="rounded-xl bg-info-soft p-3 text-sm font-semibold text-info">
              {notice}
            </p>
          )}
          <Button type="submit" size="lg" disabled={busy} className="group/cta w-full rounded-full">
            {busy && <Loader2 className="animate-spin" aria-hidden="true" />}
            {create ? t('auth.createAccount') : t('auth.signIn')}
            {/* Hidden until the pointer or keyboard focus reaches the button, then the arrow opens up beside the label and nudges forward. */}
            {!busy && (
              <span
                aria-hidden="true"
                className="-ms-2 inline-flex w-0 overflow-hidden opacity-0 transition-[width,margin,opacity] duration-200 ease-out group-hover/cta:ms-0 group-hover/cta:w-4 group-hover/cta:opacity-100 group-focus-visible/cta:ms-0 group-focus-visible/cta:w-4 group-focus-visible/cta:opacity-100 motion-reduce:transition-none"
              >
                <ArrowRight className="-translate-x-1 transition-transform duration-200 ease-out group-hover/cta:translate-x-0 group-focus-visible/cta:translate-x-0 motion-reduce:transition-none" />
              </span>
            )}
          </Button>
        </form>
          </TabsContent>
        </Tabs>
      </div>
    </main>
  )
}
