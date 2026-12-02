import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Navigate, useLocation } from 'react-router-dom'
import '@fontsource-variable/inter'
import '@fontsource-variable/noto-naskh-arabic'
import './index.css'
import { applyTheme } from './theme'
import './pwa/install'
import { recoverOnce } from './pwa/recover'
import { registerSW } from 'virtual:pwa-register'
import App from './App'
import { AppProvider, useApp } from './app/AppContext'
import { ToastProvider, useToast } from './components/Toast'
import { TooltipProvider } from './components/ui/tooltip'
import { SyncProvider, useSync } from './sync/SyncProvider'
import { SignIn } from './pages/SignIn'
import { ResetPassword } from './pages/ResetPassword'
import { onAccessRevoked } from './sync/engine'
import { useEffect, useLayoutEffect } from 'react'
import { Loader2 } from 'lucide-react'

function AccessRevokedNotice() {
  const { t } = useApp()
  const toast = useToast()
  useEffect(
    () => onAccessRevoked(({ projectName }) => toast.show({
      kind: 'warning',
      message: t('access.removed', { project: projectName }),
      duration: 10_000,
    })),
    [t, toast],
  )
  return null
}

function Gate() {
  const { t } = useApp()
  const { configured, loading, session, passwordRecovery, projectsLoading, device } = useSync()
  const location = useLocation()
  // Shell owns richer page titles while signed in. As soon as that session ends, replace its
  // project title before the signed-out screen is painted.
  useLayoutEffect(() => {
    if (configured && !session) document.title = t('app.name')
  }, [configured, session, t])
  if (configured && loading) return null
  // Supabase recovery links intentionally create a short-lived session. Never let that session
  // enter the project UI, even if Supabase redirected to the site root instead of the requested path.
  if (configured && passwordRecovery && location.pathname !== '/reset-password') {
    // Keep the fragment until the isolated recovery client has exchanged it. Dropping the hash here
    // can discard Supabase's one-time access token before the new-password form receives a session.
    return <Navigate to={`/reset-password${location.search}${location.hash}`} replace />
  }
  // Password recovery creates a temporary authenticated session, but it must remain on the reset form
  // instead of entering the project UI before the person has chosen their new password.
  if (configured && location.pathname === '/reset-password') return <ResetPassword />
  if (configured && !session) {
    // Do not leave a protected page such as /settings/account in the address bar after sign-out.
    // Invite URLs must remain intact because SignIn reads their code from the query string.
    const publicAuthPath = location.pathname === '/' || location.pathname === '/join' || location.pathname === '/api/invite'
    if (!publicAuthPath) return <Navigate to="/" replace />
    return <SignIn />
  }
  // Signed in, but the local account cache is still being checked/prepared.
  if (configured && device.state === 'checking') return null
  // Signing out clears the local database. On the next sign-in it is therefore temporarily empty;
  // do not flash the no-project / join-with-code screen before the first pull has answered.
  if (configured && session && device.state === 'ok' && projectsLoading) {
    return (
      <main className="grid min-h-dvh place-items-center px-4">
        <div role="status" aria-live="polite" className="flex items-center gap-3 text-sm font-medium text-muted-foreground">
          <Loader2 aria-hidden="true" className="size-5 animate-spin text-primary" />
          {t('sync.fetchingProjects')}
        </div>
      </main>
    )
  }
  return <App />
}

function Providers() {
  // Toast labels and direction follow the current language.
  const { t, lang } = useApp()
  return (
    <ToastProvider dismissLabel={t('common.close')} rtl={lang === 'ur'}>
      <TooltipProvider>
        <SyncProvider>
          <AccessRevokedNotice />
          <Gate />
        </SyncProvider>
      </TooltipProvider>
    </ToastProvider>
  )
}

applyTheme()

// A screen file that no longer exists (new version published): reload the current version 
window.addEventListener('vite:preloadError', (e) => {
  if (recoverOnce()) e.preventDefault()
})

// Register the service worker from the very first visit (also on the sign-in screen), so the app is
// installable and works offline right away. Updates are offered later by the shell.
if (import.meta.env.PROD) registerSW({ immediate: true })

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <AppProvider>
        <Providers />
      </AppProvider>
    </BrowserRouter>
  </StrictMode>,
)
