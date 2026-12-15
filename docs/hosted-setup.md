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
2. **Authentication > Emails > Templates**
   - **Magic link**: subject `Your Wildcare Reporter sign-in code`, body from
     `supabase/templates/magic_link.html`.
   - **Invite user**: subject `You're invited to Wildcare Reporter`, body from
     `supabase/templates/invite.html`.
3. **Authentication > Multi-Factor**: make sure **TOTP (App Authenticator)**
   is enabled. Staff need it; the database only grants staff access to
   sessions that used it.
4. **Before the volunteer pilot**: set up custom SMTP under
   **Authentication > Emails > SMTP Settings**. The built-in sender only
   delivers to members of the Supabase organization and a few emails per hour.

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
