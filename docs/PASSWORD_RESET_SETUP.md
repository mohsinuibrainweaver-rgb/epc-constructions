# Forgot password: setting it up

The screens and the code are finished and tested on a pretend backend. For real emails to go out, four things have to be done once in your own Supabase project and mail account. Until then, "Forgot password?" is visible but ends with "Password reset is not available yet", because the function does not exist.

How it works and why it is safe: `docs/FORGOT_PASSWORD_PLAN.md`.

## 1. A mail service (about 10 minutes)

Supabase cannot send a 4-digit code, so the function sends the email itself through a mail service. The code uses **Resend** (resend.com, free for 100 emails a day, far more than this app needs).

1. Create a Resend account and add an **API key** (Sending access is enough). Keep it secret.
2. Add and verify a **domain you control** (Resend shows the DNS records to add). Without a verified domain Resend only delivers to the email of your own Resend account, so a partner would never get a code.
3. Choose the sender, for example `EndPoint Construction <no-reply@yourdomain.com>`.

## 2. The database part

In Supabase open **SQL Editor**, paste the whole of `supabase/schema.sql` and press **Run**. It is safe to run again on a project that already has the earlier parts. It adds two closed tables and six functions that only the server key can use.

## 3. The function

With the Supabase CLI (`npm i -g supabase`, then `supabase login` and `supabase link --project-ref YOUR-PROJECT-ID`):

```bash
supabase functions deploy password-reset --no-verify-jwt
```

`--no-verify-jwt` is required: the person is signed out when they use it. (In the dashboard this is the "Verify JWT" switch on the function, which must be off.) The function protects itself with the limits in the database.

## 4. The three secrets

```bash
supabase secrets set OTP_PEPPER="$(openssl rand -hex 32)" RESEND_API_KEY="re_xxxxxxxx" MAIL_FROM="EndPoint Construction <no-reply@yourdomain.com>"
```

- `OTP_PEPPER` is a long random secret used to scramble codes, emails and addresses before they are stored. Keep a copy. If you change it, any code that was already sent stops working (people just ask again).
- Optional: `ALLOWED_ORIGINS` (comma separated) if the app is served from a different address than `https://epc-construction.vercel.app` or localhost.

## 5. Try it

Open the app, choose **Forgot password?**, enter the email of an account, and wait for the email. Then check the screens in Urdu too (the email always carries both languages).

If something is wrong:

| What you see | Likely cause |
| --- | --- |
| "Password reset is not available yet" | The function is not deployed, or one of the three secrets is missing |
| "Something went wrong" right after Send code | Look in Supabase > Edge Functions > `password-reset` > Logs |
| The screen says a code was sent but no email arrives | Check the spam folder, then the Resend dashboard (domain not verified, wrong `MAIL_FROM`, key without permission). The function logs "mail failed" without ever logging the code |
| "Too many requests" | The limits did their job (1 code a minute, 5 a day per email, 10 per hour per network). Wait, or clear the rows in `password_reset_log` while testing |

## 6. What is tested without any of this

```bash
npx vite-node scripts/password-reset-test.ts          # the real SQL and handler: limits, locks, single use, closed tables
npx vite-node scripts/password-reset-client-test.ts   # how the screens read the answers
npx vite-node scripts/schema-test.ts                  # the schema still loads twice and upgrades
```

To click through the three screens with no account: start the `epc-dev-fakesync` preview (a pretend backend). `tester@example.com` is the one account that exists. The pretend code is shown at `http://localhost:54397/__otp?email=tester@example.com`, and `/__otp-reset` clears its limits.

Limits of those tests: PGlite runs a single connection, so the "ten guesses at once" test checks the counting, not real parallel connections. The real protection against parallel guesses is in the SQL: one row lock per email plus a per-email advisory lock, so the attempt counter goes up inside the same locked statement that reads the row. It has not been run against a live Supabase project.

## 7. Changing the code length

`CODE_LENGTH` in `supabase/functions/password-reset/logic.ts` and in `src/auth/passwordReset.ts` (keep both the same), plus the wording "4-digit" in the `fp.*` and `ph.code` texts of `src/i18n/en.ts` and `ur.ts`, and the "4 wrong tries" arithmetic in the plan. A 6-digit code makes guessing 100 times harder.
