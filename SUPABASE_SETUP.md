# Supabase and Vercel setup

## 1. Create the Supabase project

1. Create a Supabase project and choose its data region.
2. In the SQL Editor, run [`supabase/schema.sql`](./supabase/schema.sql).
3. In **Project Settings → API**, copy the project URL and the publishable/anon key. These are the only Supabase values needed by this app.
4. In **Authentication → URL Configuration**, set the production site URL and add your local and production app URLs to the redirect allow list.
5. To enable Google sign-in:
   - Under **Authentication → URL Configuration**, set the site URL to `https://bunkvibe.vercel.app` and add `https://bunkvibe.vercel.app/**` to the redirect URL allow list.
   - Under **Authentication → Providers → Google**, enable Google and enter the OAuth client ID and secret from Google Cloud.
   - In the Google Cloud OAuth client's **Authorized JavaScript origins**, add `https://bunkvibe.vercel.app`.
   - In the Google Cloud OAuth client's **Authorized redirect URIs**, add `https://lergxanqooyajjlcdqnt.supabase.co/auth/v1/callback`. This is the Supabase callback; do not use the Vercel URL as Google's callback.
   - Save the provider settings. Google sign-in is optional.

## 2. Configure Vercel

In the Vercel project’s **Settings → Environment Variables**, add:

| Name | Value |
| --- | --- |
| `SUPABASE_URL` | Your Supabase project URL |
| `SUPABASE_ANON_KEY` | Your Supabase publishable/anon key |

Set them for the environments you deploy, then redeploy. The `/api/config` function exposes only these public client settings. The API validates the signed-in user and uses the user's JWT; the database row-level security policy restricts each account to its own state.

**Never put the Supabase `service_role` key in this project or in browser code.** The app does not need it.

## 3. Run locally

Install dependencies and use Vercel's local development server so `/api/*` functions are available:

```powershell
npm.cmd install
npm.cmd install --global vercel
Copy-Item .env.example .env
# Fill in SUPABASE_URL and SUPABASE_ANON_KEY in .env
vercel.cmd dev
```

Open the local URL printed by Vercel. Opening `index.html` directly with `file://` will not provide the API functions.

## Existing browser data

After a user signs in or creates a Supabase account with the same email address used by the old local account, BunkVibe imports that matching browser-local app state when no cloud state exists yet. The local password is not migrated; authentication is handled by Supabase. Keep an exported JSON backup before clearing browser data.

## Verify the setup

- Create an account and confirm the email if Supabase email confirmation is enabled.
- Sign in, update the profile or attendance, and check that the Cloud Sync panel reports a successful save.
- Sign in on another browser/device and confirm that the same app state loads.
- In Supabase Table Editor, verify `user_app_state` rows are associated with the corresponding authenticated user IDs.
- If Google sign-in stops at the Supabase `/auth/v1/authorize` URL, verify that the Google provider is enabled and that the Google OAuth client has the Supabase callback URI above. The app URL (`https://bunkvibe.vercel.app/`) is the separate post-login redirect and must be allowed in Supabase.
