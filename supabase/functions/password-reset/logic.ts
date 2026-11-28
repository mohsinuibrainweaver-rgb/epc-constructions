// Pure pieces of the "password-reset" Edge Function: making and hashing codes, the password rules, the email text.
// No Deno or network calls here, so scripts/password-reset-test.ts can run it as it is. See docs/FORGOT_PASSWORD_PLAN.md.

/** How many digits the emailed code has. The screen (src/auth/passwordReset.ts) must use the same number. */
export const CODE_LENGTH = 4
export const CODE_MINUTES = 10
export const COOLDOWN_SECONDS = 60

export type Lang = 'en' | 'ur'

export const normaliseEmail = (email: string): string => email.trim().toLowerCase()
export const isEmail = (email: string): boolean => email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)

const bytes = (n: number): Uint8Array => crypto.getRandomValues(new Uint8Array(n))

/**
 * A code of CODE_LENGTH digits, each digit equally likely (leading zeros allowed). Random numbers that would make some codes more
 * likely than others (the leftover of the range after dividing by 10^n) are thrown away and drawn again.
 */
export function randomCode(length = CODE_LENGTH): string {
  const space = 10 ** length
  const limit = 2 ** 32 - (2 ** 32 % space)
  for (;;) {
    const n = new DataView(bytes(4).buffer).getUint32(0)
    if (n < limit) return String(n % space).padStart(length, '0')
  }
}

const toBase64Url = (b: Uint8Array): string => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

/** A reset token: 256 random bits. */
export const randomToken = (): string => toBase64Url(bytes(32))

/** Keyed hash (HMAC-SHA-256) as lower-case hex. Without the secret a stored hash cannot be checked against guesses. */
export async function hmac(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message)))
  return Array.from(sig, (b) => b.toString(16).padStart(2, '0')).join('')
}
export const emailHash = (secret: string, email: string): Promise<string> => hmac(secret, `email:${normaliseEmail(email)}`)
export const ipHash = (secret: string, ip: string): Promise<string> => hmac(secret, `ip:${ip}`)
export const codeHash = (secret: string, email: string, code: string): Promise<string> => hmac(secret, `code:${normaliseEmail(email)}:${code}`)
export const tokenHash = (secret: string, token: string): Promise<string> => hmac(secret, `token:${token}`)

// ---- the new password: the same rules as the app (src/lib/password.ts), enforced here as well -----------------------------------

const COMMON = ['password', 'passw0rd', 'qwerty', 'qwertyuiop', 'letmein', 'welcome', 'admin', 'iloveyou', 'abc123', 'monkey', 'dragon', 'pakistan', 'construction', 'endpoint', 'house']
const isCommon = (pw: string): boolean => {
  const p = pw.toLowerCase()
  if (/^(.)\1+$/.test(p)) return true
  if ('0123456789'.includes(p) || '9876543210'.includes(p) || 'abcdefghijklmnopqrstuvwxyz'.includes(p)) return true
  const word = p.replace(/[^a-z]/g, '')
  return COMMON.some((c) => word === c || (c.length >= 6 && p.startsWith(c)))
}

/** 'short' under 8 characters, 'long' over 72 bytes (what the auth service accepts), 'weak' for a missing case or number or a common password. */
export function checkNewPassword(pw: string): 'ok' | 'short' | 'long' | 'weak' {
  if (pw.length < 8) return 'short'
  if (new TextEncoder().encode(pw).length > 72) return 'long'
  if (!/[a-z]/.test(pw) || !/[A-Z]/.test(pw) || !/\d/.test(pw) || isCommon(pw)) return 'weak'
  return 'ok'
}

// ---- the emails ----------------------------------------------------------------------------------------------------------------

export interface Mail {
  subject: string
  text: string
  html: string
}

const frame = (inner: string): string =>
  `<div style="font-family:Arial,Helvetica,sans-serif;max-width:480px;margin:0 auto;padding:24px;color:#171717">${inner}<p style="color:#737373;font-size:12px;margin-top:24px">EndPoint Construction</p></div>`

/** The code email. Both languages are always in it, the person's own language first. */
export function codeEmail(code: string, lang: Lang): Mail {
  const en = {
    title: 'Your password reset code',
    line: `Use this code to choose a new password. It works for ${CODE_MINUTES} minutes and only once.`,
    warn: 'Never share this code. We will never ask for it. If you did not ask for it, you can ignore this email: your password stays as it is.',
  }
  const ur = {
    title: 'آپ کے پاس ورڈ ری سیٹ کا کوڈ',
    line: `نیا پاس ورڈ بنانے کے لیے یہ کوڈ استعمال کریں۔ یہ ${CODE_MINUTES} منٹ تک اور صرف ایک بار چلے گا۔`,
    warn: 'یہ کوڈ کسی کو نہ بتائیں۔ ہم کبھی یہ کوڈ نہیں مانگتے۔ اگر آپ نے یہ نہیں منگوایا تو اس ای میل کو نظر انداز کر دیں: آپ کا پاس ورڈ ویسا ہی رہے گا۔',
  }
  const order = lang === 'ur' ? [ur, en] : [en, ur]
  const block = (c: typeof en, rtl: boolean) =>
    `<div ${rtl ? 'dir="rtl" style="text-align:right"' : ''}><h2 style="margin:0 0 8px;font-size:18px">${c.title}</h2><p style="margin:0 0 8px">${c.line}</p><p style="color:#525252;font-size:13px;margin:8px 0 0">${c.warn}</p></div>`
  const codeBox = `<p dir="ltr" style="font-size:36px;letter-spacing:12px;font-weight:700;text-align:center;background:#f4f4f5;border-radius:12px;padding:16px;margin:16px 0">${code}</p>`
  return {
    subject: lang === 'ur' ? `${code} آپ کا اینڈ پوائنٹ کنسٹرکشن کوڈ ہے` : `${code} is your EndPoint Construction code`,
    text: `${order[0].title}\n\n${code}\n\n${order[0].line}\n${order[0].warn}\n\n${order[1].title}\n${order[1].line}\n${order[1].warn}`,
    html: frame(`${block(order[0], order[0] === ur)}${codeBox}${block(order[1], order[1] === ur)}`),
  }
}

/** Sent after a successful reset, so a reset the owner did not ask for does not go unnoticed. */
export function changedEmail(lang: Lang): Mail {
  const en = { title: 'Your password was changed', line: 'The password of your EndPoint Construction account was just changed, and you were signed out on all devices. If this was you, no action is needed. If it was not, reset your password again right away and tell your partner.' }
  const ur = { title: 'آپ کا پاس ورڈ تبدیل کر دیا گیا', line: 'آپ کے اینڈ پوائنٹ کنسٹرکشن اکاؤنٹ کا پاس ورڈ ابھی تبدیل ہوا ہے اور آپ کو تمام ڈیوائسز سے سائن آؤٹ کر دیا گیا ہے۔ اگر یہ آپ نے کیا ہے تو کچھ کرنے کی ضرورت نہیں۔ اگر نہیں، تو فوراً دوبارہ پاس ورڈ ری سیٹ کریں اور اپنے ساتھی کو بتائیں۔' }
  const order = lang === 'ur' ? [ur, en] : [en, ur]
  const block = (c: typeof en, rtl: boolean) => `<div ${rtl ? 'dir="rtl" style="text-align:right"' : ''}><h2 style="margin:0 0 8px;font-size:18px">${c.title}</h2><p style="margin:0 0 12px">${c.line}</p></div>`
  return {
    subject: lang === 'ur' ? 'آپ کا پاس ورڈ تبدیل ہو گیا' : 'Your EndPoint Construction password was changed',
    text: `${order[0].title}\n${order[0].line}\n\n${order[1].title}\n${order[1].line}`,
    html: frame(`${block(order[0], order[0] === ur)}${block(order[1], order[1] === ur)}`),
  }
}
