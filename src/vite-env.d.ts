/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string
  readonly VITE_SUPABASE_ANON_KEY?: string
  readonly VITE_VAPID_PUBLIC_KEY?: string
  /** 1 = this device only, no sign-in (design work). */
  readonly VITE_DISABLE_SYNC?: string
}

declare module '*.svg' {
  const src: string
  export default src
}
