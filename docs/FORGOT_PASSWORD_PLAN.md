# Forgot password with a 4-digit email code: analysis and plan

## 1. What exists today

- Sign-in is email and password through Supabase Auth (`src/pages/SignIn.tsx`). There is no way back in if the password is forgotten.
- No email is sent by the project at all. "Confirm email" is switched off (`docs/SUPABASE_SETUP.md`), and no mail service is set up.
- Supabase's own emailed codes are 6 digits or more, so a 4-digit code cannot come from Supabase Auth. It needs a small backend of our own.
- There is already one Edge Function (`send-reminders`) that talks to the database with the server key over plain `fetch`. The new function follows the same style.
- Signed-in people can already change their password (`src/auth/account.ts`). That stays as it is.

## 2. The design in one paragraph

Three steps on the sign-in card: email, code, new password. The browser calls one Edge Function, `password-reset`, with three actions (`request`, `verify`, `reset`). The function creates the code, emails it, and keeps only a keyed hash of it in a table that nobody but the server can read. All counting (attempts, cool-downs, limits) happens inside the database in single locked statements, so two fast requests cannot cheat the counter. A correct code is swapped for a one-time reset token that is valid for 10 minutes. Setting the password also ends every signed-in session of that account, and a "your password was changed" email goes out.

## 3. Why a 4-digit code needs extra care

A 4-digit code has 10,000 possibilities. On its own that is guessable, so it is only acceptable with hard limits. The limits are the real security:

| Control | Value | Effect |
| --- | --- | --- |
| Life of a code | 10 minutes | A guess has to happen quickly |
| Wrong tries per code | 3, then the code is dead | One code gives an attacker 3 guesses in 10,000 (0.03%) |
| New codes per email | 1 per 60 seconds, 5 per 24 hours | At most 15 guesses a day per account (0.15%) |
| Requests per network address | 10 codes and 30 code checks per hour | Stops one machine spraying many accounts |
| Only one live code | A new request kills the older one | No stock of codes to try |
| Reset token | Random 256-bit, single use, 10 minutes | The code is not reusable and cannot be replayed |

Residual risk: about a 1-in-700 chance per day that someone who knows only the email address guesses right, if they keep hammering one account. The limits cannot be raised without hurting real users, so if that is too high, the answer is a longer code (one constant, `CODE_LENGTH`, in `logic.ts` and the same value in the screen). It is the only knob that lowers the risk further, and I would recommend 6 digits if the app ever holds more than this one family's data.

## 4. Other protections

- **No account guessing.** The answer to "send me a code" is the same whether or not the email has an account. For an unknown email the server stores a decoy record that behaves exactly like a real one (same wrong-try count, same expiry), so even the lock-out message does not reveal anything. The email is sent in the background so the reply time is the same.
- **Codes are never stored in clear.** Only `HMAC-SHA-256(secret, email + code)` is kept. The secret (`OTP_PEPPER`) lives only in the function's settings. Emails and network addresses are stored only as keyed hashes too.
- **Safe comparison and counting.** The attempt counter goes up in the same locked statement that reads the row, before the code is compared.
- **Tokens and rows expire** and old rows are deleted.
- **The table is closed.** Row-level security on, no policies, no access for the app's public or signed-in roles. Only the server key can call the functions.
- **Strong new password, enforced on the server** with the same rules as the app (8 or more characters, upper and lower case, a number, not a common password), not only in the browser.
- **After a reset:** every session on every device is ended, and a notice email is sent so a stranger's reset does not go unnoticed.
- **Nothing sensitive in logs.** Codes and tokens are never logged.
- **CORS** only for the live site and localhost.
- **Reset is never automatic sign-in.** After a reset the person signs in with the new password.

## 5. Use cases covered

| # | Situation | What happens |
| --- | --- | --- |
| 1 | Forgot password on the sign-in screen | "Forgot password?" under the password field opens the three steps |
| 2 | Email has no account | Same "code sent" screen. Nothing is revealed |
| 3 | Mistyped email | Format check first. The person can go back and change it |
| 4 | Code does not arrive | "Send a new code" after a 60-second countdown. Spam folder hint |
| 5 | Wrong code | A clear message. After 3 wrong tries the code is dead and a new one is needed |
| 6 | Code expired (10 minutes) | "This code has expired" and a button for a new one |
| 7 | Asked for a new code | The old code stops working at once |
| 8 | Asking too often | Friendly "try again in N minutes" instead of an error |
| 9 | Phone goes to the mail app and the app reloads | Email and the countdown are remembered for 10 minutes, so the code step comes back. The code and token are never saved |
| 10 | Pasted or auto-filled code | Digits are picked out of the pasted text. The phone's one-time-code suggestion is enabled. It checks itself when the 4th digit lands |
| 11 | New password too weak, or not matching | The same strength meter and match check as Create account. The server refuses a weak one too |
| 12 | Password change succeeded | Back to Sign in with the email filled in and a success message. All other devices are signed out |
| 13 | Offline | Clear "you need internet" message. Nothing is sent |
| 14 | Sync not set up (local-only mode) | The link is hidden, since there are no accounts |
| 15 | Function or mail service not set up | "Password reset is not available yet". If the mail service fails after a code is stored, the person sees the normal code screen (the reply must not reveal whether the account exists), and the owner finds "mail failed" in the function log |
| 16 | Urdu and right-to-left | All text in English and Urdu. Digits and email stay left-to-right. The email itself carries both languages |
| 17 | Screen reader and keyboard | Labels, live announcements, focus moves to each step's field, the code field is a single numeric input |
| 18 | Reload on the password step | The code was used up, so the person asks for a new one. No secret is kept in the browser |
| 19 | Someone else resets your password | You get the "password changed" email, and your sessions end |

## 6. What gets built

1. `supabase/schema.sql`: tables `password_resets` and `password_reset_log`, functions `pwreset_request`, `pwreset_verify`, `pwreset_finish`, `pwreset_release`, `pwreset_revoke_sessions`. Locked to the server key. Safe to run again.
2. `supabase/functions/password-reset/`: `logic.ts` (codes, hashing, password rules, email text), `handler.ts` (the three actions, with the database, mail and auth injected so it can be tested) and `index.ts` (the Deno wiring).
3. `src/auth/passwordReset.ts`: the browser's calls and the mapping of answers to plain results.
4. `src/pages/ForgotPassword.tsx` and the "Forgot password?" link in `SignIn.tsx`; the pill button is shared as `AuthSubmit`.
5. English and Urdu text (`fp.*`).
6. `scripts/password-reset-test.ts`: runs the real SQL in PGlite through the real handler, plus the browser calls. `scripts/fake-supabase.mjs` learns the same protocol so the screens can be tried locally.
7. `docs/PASSWORD_RESET_SETUP.md`: the few steps the owner must do (run the SQL, deploy the function, set three secrets, choose a mail sender).

## 7. What cannot be done from here

There is no Supabase CLI, Docker or mail account on this machine, so the function cannot be deployed and a real email cannot be sent. The owner has to do the steps in `docs/PASSWORD_RESET_SETUP.md`. Until then the link is on screen, and asking for a code ends with "Password reset is not available yet".

The tests run the real SQL and handler in PGlite on a single connection. That checks the counting and the rules, not real parallel connections, and nothing has been run against a live Supabase project.
