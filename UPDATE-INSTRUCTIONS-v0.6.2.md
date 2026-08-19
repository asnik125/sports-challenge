# Sports Challenge v0.6.2 — Update Instructions

## Before GitHub

1. Read `docs/V0.6.2-SETUP.md`.
2. Run `npm install` locally.
3. Add the three Firebase Admin values to `.env.local`.
4. Restart the local app.
5. Test the new v0.6.2 functions.
6. Deploy the updated Firestore rules once with `firebase deploy --only firestore:rules`.

## GitHub upload

Use the detailed document included in this build:

`docs/Sports-Challenge-GitHub-Upload-Guide.docx`

## After GitHub push

1. Vercel automatically starts a Production deployment.
2. Ensure the three `FIREBASE_ADMIN_*` environment variables exist in Vercel.
3. If they were added after the deployment started, redeploy once.
4. Wait for **Ready / Production**.
5. Test `https://sports.vanaku.com`.

## v0.6.2 acceptance checks

- fake password-reset email is rejected before an email is sent;
- real account receives password-reset email;
- player can change display name;
- player can change password after current-password confirmation;
- player can request verified email change;
- admin can Hide/Show a player with confirmation;
- hidden player is absent from standings;
- admin can permanently Delete a player only after typing `DELETE`;
- Admin accounts cannot be hidden/deleted while they retain Admin role.
