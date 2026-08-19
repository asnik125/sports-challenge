# Sports Challenge v0.6.2 — Release Notes

## Added

### Password reset account check
- `Forgot password?` now checks that the entered email belongs to a Firebase Authentication account before sending the reset email.
- Unknown email: the user sees `No Sports Challenge account was found for this email address.`
- Existing email: Firebase sends the normal password-reset email.
- This check is performed server-side and requires Firebase Admin credentials.

### Player profile account editing
Players can now update from **Profile**:
- display name;
- email address;
- password.

Security behavior:
- name can be changed directly;
- email/password changes require the current password;
- a new password must be entered twice;
- email change uses Firebase `verifyBeforeUpdateEmail`, so the new email becomes active only after the user confirms the verification link sent to that address.

### Admin player visibility and deletion
Admin → Players now supports:
- **Hide** / **Show** a player with confirmation;
- hidden players remain able to sign in and make picks, but are excluded from standings/player-facing lists;
- **Delete** a player permanently after typing `DELETE` as confirmation;
- permanent delete removes the Firebase Authentication account and the Sports Challenge profile;
- Admin accounts cannot be hidden or deleted until Admin role is removed;
- historical pick documents are intentionally retained.

## Security / infrastructure
- Added server-only Firebase Admin integration for account lookup and permanent deletion.
- Added `FIREBASE_ADMIN_PROJECT_ID`, `FIREBASE_ADMIN_CLIENT_EMAIL`, and `FIREBASE_ADMIN_PRIVATE_KEY` configuration placeholders.
- Firestore profile rules were tightened so a player cannot change their own `hidden` flag.

## Documentation
- Included `docs/Sports-Challenge-GitHub-Upload-Guide.docx` — the detailed Git/GitHub/Vercel upload procedure.
- Added `docs/V0.6.2-SETUP.md` with one-time Firebase Admin / Vercel setup instructions.

## Fixed

### New players could not save picks in live seasons
- Fixed `Missing or insufficient permissions` when a newly registered player attempted to save a pick in a live season.
- Root cause: Firestore Security Rules accessed optional season fields such as `mode` and `testNow` directly. Live seasons such as NFL 2026 do not require these test-mode fields, so their absence could cause rule evaluation to fail and deny the write.
- Firestore Rules now use safe default values for optional test-mode fields.
- A season without `mode` is treated as a normal live season.
- Test-mode behavior remains unchanged for seasons that explicitly use `mode: "test"`.
- The fix was published to Firestore and verified successfully with an existing newly registered player account in production.
