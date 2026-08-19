# Sports Challenge v0.7.0 — Local update notes

This build adds the approved tournament scoring rules, a permanent Rules page, and first-time player Rules onboarding.

## Important local setup
The ZIP intentionally does **not** contain `.env.local` or Firebase Admin secrets.
Before local testing, copy your existing `.env.local` from the working v0.6.2 folder into the root of this v0.7.0 folder.

`secrets/` and Firebase Admin service-account JSON files are explicitly excluded by `.gitignore`. Never commit them to GitHub.

## Test checklist
1. Login/Register shows the short Sports Challenge description.
2. Register a brand-new player: the first authenticated page should be **Rules**.
3. From Rules, leave immediately using the normal navigation or `Go to Picks`; there must be no mandatory acknowledgement.
4. Sign out and sign back in with that same new player: the login should now go directly to **Picks**.
5. Confirm **Rules** remains permanently available in the authenticated top navigation.
6. Confirm Rules explains how to choose/change picks, kickoff locking, joining late, Missed games/weeks, scoring, Accuracy, Participation, tie-breaks, and timezones.
7. Existing pre-v0.7 players should continue to Picks normally and should not be unexpectedly forced through onboarding.
8. Existing and new players can still save picks for OPEN games.
9. Standings → Week shows Points, Correct, Wrong, Missed, Picks Made, Accuracy, Participation.
10. Standings → Season shows the same scoring columns.
11. Ranking order is Points, then Picks Made, then Accuracy.
12. Standings contains a small link back to the full Rules page.
13. Verify Profile editing, Forgot Password, Admin Test Tools, Hide/Show/Delete still work.

## Firebase Rules
`firestore.rules` includes the production fix for optional `mode`, `testNow`, and `testOpenAt` fields that was verified with a newly registered player.

The new `rulesShown` / `rulesShownAt` profile fields do not require a new collection or a manual database migration. New profiles receive `rulesShown: false`; existing profiles without the field are treated as already onboarded.


### Rules page simplified
- Player Rules now focus on how to pick, joining during the season, scoring, and standings.
- Detailed time/test-clock explanation is Admin-only on Test Clock.
- Removed player-facing results definitions, Accuracy/Participation formulas, worked example, and Ready to play footer.

## v0.7.0 final test polish
- `Test Tools` and `Admin mode` now display status separately from the action that changes it.
- Signed-in users have a subtle `Found a bug?` link under the Sports Challenge name.
- Bug reports are written to Firestore collection `bugReports`; publish the included `firestore.rules` when deploying this build.
