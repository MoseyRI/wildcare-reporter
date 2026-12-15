# Hosted Supabase setup (one time)

Project: **wildcare-reporter** in the **Wildcare** organization (Free plan,
East US / North Virginia). Do these once, in order, in the Supabase dashboard
(https://supabase.com/dashboard). Settings live under the project's left-hand
menu.

## 1. Auth: invite-only, email codes

1. **Authentication > Sign In / Providers**
   - Turn **off** "Allow new users to sign up". (Invited users can still sign in.)
   - Leave "Allow anonymous sign-ins" **off**.
   - Under **Email**: keep it enabled, set **Email OTP expiration** to `600`
     seconds and **Email OTP length** to `6`. Click **Save**.
2. **Email templates: leave the defaults for now.** Supabase only allows
   custom templates once custom SMTP is set up (step 4). Until then:
   - Sign-in emails contain a **link**, not a 6-digit code, because the
     default "Magic link" template doesn't include the code.
   - Phase 2 must not ship until step 4 is done, because the app's sign-in
     screen asks for the code.
   - Nothing in the database depends on the template, so Phase 1 works as is.
3. **Authentication > Multi-Factor**: make sure **TOTP (App Authenticator)**
   is enabled. Staff need it; the database only grants staff access to
   sessions that used it.
4. **Before the volunteer pilot (required): custom SMTP, then templates.**
   The built-in sender only delivers to members of the Supabase organization,
   at a few emails per hour, so invited volunteers would never get their emails.
   1. Pick an email provider (for example Resend, Postmark or Amazon SES) and
      verify a Wildcare sending domain with it (SPF and DKIM records).
   2. **Authentication > Emails > SMTP Settings**: turn on custom SMTP and
      enter the provider's host, port, username and password, plus a sender
      such as `reporter@<wildcare domain>`.
   3. **Authentication > Emails > Templates**:
      - **Magic link**: subject `Your Wildcare Reporter sign-in code`, body
        from `supabase/templates/magic_link.html` (shows `{{ .Token }}`).
      - **Invite user**: subject `You're invited to Wildcare Reporter`, body
        from `supabase/templates/invite.html`.
   4. Send yourself a test sign-in and check that the 6-digit code arrives.

## 2. Data API

**Project Settings > Data API**: exposed schemas should be `public` (and
`graphql_public`) only. Do not expose `private`.

## 3. Database changes

Migrations in `supabase/migrations/` are applied by the "Deploy to Supabase"
GitHub Actions workflow after a merge to `main`, once someone clicks
**Approve** (see the README).

## 4. First admin (once, after the first deploy)

1. **Authentication > Users > Add user > Create new user**: enter your own
   email, tick **Auto Confirm User**, and leave the password blank if allowed
   (you'll sign in with an emailed code).
2. **SQL Editor**, new query:

   ```sql
   select private.bootstrap_first_admin('you@example.org', 'Your Name');
   ```

   It refuses to run once any admin exists, so it can't be reused later.
3. Sign in to the staff dashboard (Phase 3) and enrol an authenticator app.
   Every other person is invited through the `invite-user` function.

## 5. Security advisor

**Advisors > Security Advisor**: run it after each deploy and fix anything
flagged before release.
