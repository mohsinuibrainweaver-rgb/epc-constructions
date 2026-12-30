// The project's settings come from the environment, never from this file: a local .env (see .env.example) while developing,
// and Vercel > Settings > Environment Variables for each deployed copy. `npm run build` stops when one is missing
// (vite.config.ts), so a copy without its settings can never replace a working one.
// All three are public values that end up in the browser: the data is protected by the row level security in
// supabase/schema.sql. Never put the "service_role" / secret key, the VAPID private key or a password in a VITE_ variable.

/** Supabase > Project Settings > API: the Project URL. */
export const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL ?? ''
/** Supabase > Project Settings > API: the "anon" / "publishable" key. */
export const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY ?? ''

/** Public key for push notifications. Its private half lives only in Supabase, as VAPID_PRIVATE_KEY (docs/PUSH_SETUP.md). */
export const VAPID_PUBLIC_KEY = import.meta.env.VITE_VAPID_PUBLIC_KEY ?? ''
