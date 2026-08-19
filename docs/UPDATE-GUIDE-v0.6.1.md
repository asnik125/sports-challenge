# Sports Challenge v0.6.1 — update and operations guide

## What changed in v0.6.1

1. **Test Tools control moved into Admin UI.**
   - Open Sports Challenge as an Admin.
   - Turn **Admin mode ON**.
   - Open **Admin**.
   - Use the **Test Tools ON/OFF** switch.
   - The setting is stored in Firestore at `settings/app.testToolsEnabled`.
   - After the switch is changed once, Vercel `NEXT_PUBLIC_TEST_TOOLS` is no longer needed for day-to-day control.
   - No GitHub commit and no Vercel redeploy are required when toggling Test Tools from Admin.

2. **Registration now requires password confirmation.**
   - Register shows `Password` and `Confirm password`.
   - The account is not created unless the two values match.

3. **Forgot password added to Login.**
   - Enter the account email on the Login screen.
   - Click **Forgot password?**
   - Firebase Authentication sends the password-reset email.
   - `sports.vanaku.com` must remain in Firebase Authentication → Settings → Authorized domains.

## Normal code changes: features and bug fixes

Use this process for changes to application code:

1. Work on the project locally.
2. Make the code change.
3. Run and test locally.
4. Commit and push to GitHub `main`.
5. Vercel automatically starts a Production deployment.
6. In Vercel, confirm the deployment is **Ready / Production**.
7. Test `https://sports.vanaku.com`.

You do **not** normally need to change GoDaddy, DNS, Firebase Authorized Domains, or manually upload files to Vercel.

## Test Tools only

For normal Test Tools ON/OFF changes after v0.6.1:

`Sports Challenge → Admin mode ON → Admin → Test Tools ON/OFF`

Do not change `NEXT_PUBLIC_TEST_TOOLS` in Vercel for routine use. The old environment variable remains only as a compatibility fallback until the Admin switch has saved a Firestore value.

## Deployment note for this release

This archive includes the production TypeScript fixes made after the original v0.6 archive, so it is suitable as the new local baseline for future work.
