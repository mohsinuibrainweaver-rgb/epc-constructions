import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { SUPABASE_ANON_KEY, SUPABASE_URL } from './config'

const url = (import.meta.env.VITE_SUPABASE_URL as string | undefined) || SUPABASE_URL
const key = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) || SUPABASE_ANON_KEY
const PASSWORD_RECOVERY_REQUESTED_AT = 'epc.password-recovery-requested-at'
const PASSWORD_RECOVERY_WINDOW_MS = 60 * 60 * 1000

export function markPasswordRecoveryRequested() {
  try {
    localStorage.setItem(PASSWORD_RECOVERY_REQUESTED_AT, String(Date.now()))
  } catch {
    // The redirect path and recovery token still work when storage is restricted.
  }
}

export function clearPasswordRecoveryRequest() {
  try {
    localStorage.removeItem(PASSWORD_RECOVERY_REQUESTED_AT)
  } catch {
    // Nothing else needs cleaning when storage is restricted.
  }
}

function recentlyRequestedPasswordRecovery() {
  try {
    const requestedAt = Number(localStorage.getItem(PASSWORD_RECOVERY_REQUESTED_AT))
    return Number.isFinite(requestedAt) && Date.now() - requestedAt < PASSWORD_RECOVERY_WINDOW_MS
  } catch {
    return false
  }
}

// Capture this before createClient consumes and removes the recovery fragment from the address bar.
// onAuthStateChange also reports PASSWORD_RECOVERY, but this closes the small initialization race.
export const passwordRecoveryInUrl = (() => {
  try {
    const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''))
    const query = new URLSearchParams(window.location.search)
    const explicitRecovery =
      window.location.pathname === '/reset-password' ||
      query.get('recovery') === '1' ||
      hash.get('type') === 'recovery' ||
      query.get('type') === 'recovery'
    const recoveryError =
      hash.get('error_code') === 'otp_expired' ||
      query.get('error_code') === 'otp_expired' ||
      /email link is invalid|expired/i.test(hash.get('error_description') ?? query.get('error_description') ?? '')
    // Some Supabase recovery callbacks use a one-time `code` instead of a hash token. If a
    // provider/browser drops the requested path, the recent request marker still keeps that code
    // inside the isolated reset flow rather than letting the normal sign-in client consume it.
    const recoveryCallback = query.has('code') || hash.has('access_token') || query.has('error_code') || hash.has('error_code')
    return explicitRecovery || recoveryError || (recentlyRequestedPasswordRecovery() && recoveryCallback)
  } catch {
    return false
  }
})()

/** False until config.ts or .env.local holds a real project URL and public (anon) key. The app then runs on this device only. */
/** VITE_DISABLE_SYNC=1 forces local-only mode (handy for design work without signing in). */
export const syncConfigured = Boolean(!import.meta.env.VITE_DISABLE_SYNC && url && key && !url.includes('YOUR-PROJECT') && !key.includes('YOUR-ANON'))

export const supabase: SupabaseClient | null = syncConfigured
  ? createClient(url as string, key as string, {
      // A recovery URL is handled by the isolated client below. Letting this persistent client consume
      // it would save and broadcast the temporary recovery session, logging every open app tab in.
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: !passwordRecoveryInUrl },
    })
  : null

/** Memory-only auth client used exclusively while choosing a new password. It never signs in other tabs. */
export const recoverySupabase: SupabaseClient | null = syncConfigured && passwordRecoveryInUrl
  ? createClient(url as string, key as string, {
      auth: {
        // Keep Supabase's default storage key so a PKCE code verifier written when the email was
        // requested can be read here. `persistSession: false` still prevents the temporary recovery
        // session from being saved or broadcast as the app's signed-in session.
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: true,
      },
    })
  : null

export const BUCKET = 'receipts'
