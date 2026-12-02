import { useId, useRef, useState, type FormEvent } from 'react'
import { LogIn, UserPlus } from 'lucide-react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { BrandLogo } from '@/components/Brand'
import { useApp } from '@/app/AppContext'
import { Field } from '@/components/common'
import { AuthSubmit } from '@/components/AuthSubmit'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { LanguageSwitcher } from '@/components/LanguageSwitcher'
import { ForgotPassword } from '@/pages/ForgotPassword'
import { recallReset } from '@/auth/passwordReset'
import { ConfirmStatus, PasswordInput, PasswordStrength } from '@/components/PasswordFields'
import { checkPassword } from '@/lib/password'
import { cleanInviteCode, inviteJoinLink, isCompleteInviteCode } from '@/lib/invite'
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
  const nav = useNavigate()
  const [params] = useSearchParams()
  const invite = cleanInviteCode(params.get('invite') ?? '')
  const invited = isCompleteInviteCode(invite)
  const [mode, setMode] = useState<'signin' | 'create'>(() => invited && params.get('type') !== 'signin' ? 'create' : 'signin')
  const create = mode === 'create'
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [confirmTouched, setConfirmTouched] = useState(false)
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState<{ form?: string; name?: string; email?: string; password?: string; confirm?: string }>({})
  const [notice, setNotice] = useState(() => params.get('passwordReset') === '1' ? t('auth.passwordUpdatedSignIn') : '')
  // A phone can reload the app while the person reads the code in their mail app; then it opens straight on the code step.
  const [forgot, setForgot] = useState(() => Boolean(supabase && (params.get('forgot') === '1' || recallReset())))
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
    setForgot(false)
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
      if (invited) {
        const { data: validInvite, error: inviteError } = await supabase.rpc('signup_invite_is_valid', { p_code: invite })
        if (inviteError || validInvite !== true) {
          setErrors({ form: t('auth.inviteInvalid') })
          setBusy(false)
          return
        }
      }
      const { data, error } = await supabase.auth.signUp({
        ...creds,
        options: {
          data: { name: name.trim(), ...(invited ? { invite_code: invite } : {}) },
          ...(invited ? { emailRedirectTo: inviteJoinLink(window.location.origin, invite, true) } : {}),
        },
      })
      if (error) {
        // The database trigger is the final, atomic guard. The invite can become unavailable between the pre-check and signup.
        if (invited) {
          const { data: stillValid } = await supabase.rpc('signup_invite_is_valid', { p_code: invite })
          setErrors(stillValid === false ? { form: t('auth.inviteInvalid') } : { password: error.message })
        } else setErrors({ password: error.message })
      }
      // With "Confirm email" on, an email that already has an account comes back without an error and with no identities.
      else if (data.user && data.user.identities?.length === 0) setErrors({ email: t('auth.exists') })
      else {
        // With "Confirm email" on, no session comes back until the emailed link is used.
        if (!data.session) setNotice(t('auth.confirmEmail'))
        else if (invited) {
          const next = new URLSearchParams({ invite, accept: 'auto' })
          nav(`/join?${next.toString()}`, { replace: true })
        }
      }
    } else {
      const { error } = await supabase.auth.signInWithPassword(creds)
      if (error) setErrors({ password: /invalid login/i.test(error.message) ? t('auth.wrongLogin') : error.message })
      else if (invited) {
        const next = new URLSearchParams({ invite, accept: 'auto' })
        nav(`/join?${next.toString()}`, { replace: true })
      }
    }
    setBusy(false)
  }

  return (
    <main className="relative grid min-h-[calc(100dvh-2*var(--page-gap))] place-items-center auth-bg auth-bg-bright sm:rounded-2xl sm:border px-4 py-8 max-sm:pt-20">
      <LanguageSwitcher />
      <div className="grid w-full max-w-lg justify-items-start gap-5 auth-card p-6 sm:p-10">
        <BrandLogo className="h-auto w-[min(55%,9.5rem)] justify-self-center" alt={t('app.full')} />
        {forgot ? (
          <ForgotPassword
            initialEmail={email}
            onBack={() => setForgot(false)}
            onDone={(done) => {
              setForgot(false)
              setMode('signin')
              setEmail(done)
              setPassword('')
              setErrors({})
              setNotice(t('fp.done'))
            }}
          />
        ) : (
        <Tabs value={mode} onValueChange={switchMode} className="w-full">
          <TabsList aria-label={t('auth.mode')} className="w-full">
            <TabsTrigger value="signin" className="flex-1 px-2 sm:px-4"><LogIn aria-hidden />{t('auth.signIn')}</TabsTrigger>
            <TabsTrigger value="create" className="flex-1 px-2 sm:px-4"><UserPlus aria-hidden />{t('auth.createAccount')}</TabsTrigger>
          </TabsList>
          <TabsContent value={mode} className="grid gap-4">
        <h1 className="text-3xl font-semibold tracking-tight">{create ? t('auth.createTitle') : t('auth.title')}</h1>

        <form ref={formRef} className="grid w-full gap-3" onSubmit={(e) => void submit(e)} noValidate>
          {errors.form && (
            <p role="alert" className="rounded-xl bg-destructive/10 p-3 text-sm font-semibold text-destructive">
              {errors.form}
            </p>
          )}
          {create && (
            <Field label={t('set.name')} error={errors.name}>
              <Input placeholder={t('ph.name')} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />
            </Field>
          )}
          <Field label={t('auth.email')} error={errors.email}>
            <Input placeholder={t('ph.email')} type="email" inputMode="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <Field label={t('auth.password')} error={errors.password}>
            <PasswordInput
              placeholder={t(create ? 'ph.passwordNew' : 'ph.password')}
              autoComplete={create ? 'new-password' : 'current-password'}
              describedBy={create ? strengthId : undefined}
              value={password}
              onChange={(e) => {
                setPassword(e.target.value)
                if (errors.password) setErrors((x) => ({ ...x, password: undefined }))
              }}
            />
          </Field>
          {!create && supabase && (
            <div className="-mt-2 flex justify-end">
              <Button type="button" variant="link" className="h-9 px-0" onClick={() => setForgot(true)}>
                {t('fp.link')}
              </Button>
            </div>
          )}
          {create && <PasswordStrength id={strengthId} check={check} />}
          {create && (
            <div className="grid gap-1.5">
              <Field label={t('auth.confirmPassword')} error={errors.confirm}>
                <PasswordInput
                  placeholder={t('ph.passwordRepeat')}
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
          <AuthSubmit busy={busy}>{create ? t('auth.createAccount') : t('auth.signIn')}</AuthSubmit>
        </form>
          </TabsContent>
        </Tabs>
        )}
      </div>
    </main>
  )
}
