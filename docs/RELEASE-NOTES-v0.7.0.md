# Sports Challenge v0.7.0 — Release Notes

## Tournament scoring
- Primary ranking is now **Points = Correct Picks**.
- Correct pick = 1 point; wrong or missed pick = 0 points.
- Added **Wrong**, **Missed**, **Picks Made**, **Accuracy**, and **Participation** to Week and Season standings.
- Accuracy = Correct / Picks Made.
- Participation = Picks Made / Games Played.
- Ranking tie-breaks: **Points → Picks Made → Accuracy**.
- Players may join at any time; past/unpicked scorable games are simply Missed.
- Tied games are excluded from scoring statistics.

## Player-facing rules
- Added a short game description before Login/Register.
- Added a permanent authenticated **Rules** page with full gameplay and scoring instructions; Standings links to it for reference.

## Included production fix from v0.6.2 testing
- Firestore Rules safely read optional test-mode fields with `.get(..., default)` so live seasons without `mode` / `testNow` do not incorrectly deny new-player picks.
- This fix was verified in production with a newly registered player.

## Rules onboarding and permanent Rules page
- Added **Rules** to the authenticated top navigation so players can reopen the full rules at any time.
- New player profiles are created with `rulesShown: false`.
- A newly registered player is sent to **Rules** as the first authenticated screen.
- Simply opening Rules records `rulesShown: true`; there is no checkbox, acceptance button, or mandatory acknowledgement.
- Subsequent logins go directly to **Picks**.
- Existing profiles that predate this feature and have no `rulesShown` field continue to Picks normally.
- Rules now explain joining at any time, selecting/changing picks, per-game kickoff locking, partial weeks, Correct/Wrong/Missed/Pending/Tie states, Points, Accuracy, Participation, ranking tie-breaks, timezones, and a worked scoring example.
- The large duplicate scoring block on Standings was replaced with a small link to the full Rules page.


### Rules page simplified
- Player Rules now focus on how to pick, joining during the season, scoring, and standings.
- Detailed time/test-clock explanation is Admin-only on Test Clock.
- Removed player-facing results definitions, Accuracy/Participation formulas, worked example, and Ready to play footer.

### Admin/test control clarity and bug reporting
- Test Tools now separates the current ON/OFF status from the action button. The button says what clicking it will do (`Turn Test Tools OFF/ON`).
- Admin mode now separates the current status from a small `Turn off/Turn on` action, avoiding status/action ambiguity.
- Added a subtle `Found a bug?` link below the Sports Challenge brand for signed-in users.
- Added an in-app bug report form. Reports are stored in Firestore `bugReports`; only signed-in users can submit and Admins can read/manage reports according to Firestore Rules.

### Admin/Test Tools UX and standings polish
- Admin mode and Test Tools now use compact ON/OFF toggles.
- Test Tools and Test Clock are grouped together in a collapsed Developer tools section at the bottom of Admin.
- Test Clock is disabled when Test Tools are OFF.
- Bug reports are submitted through an authenticated server endpoint so users do not depend on direct Firestore create permissions.
- Season standings layout gives the Season total table more room and keeps the table contained without overlapping the performance chart.
- Season total shows week-over-week rank movement: green up arrow, red down arrow, neutral marker when unchanged; Week 1 is neutral for everyone.

### Compact season standings layout
- Reworked Season Standings to remove desktop horizontal scrolling.
- Shortened table labels (`Picks`, `Part.`), reduced card/table typography, and combined rank movement with the rank column.
- Restored useful chart space by placing player filters above the chart instead of beside it.
- Rank movement remains green up / red down / neutral on the first or unchanged week.


### Account and admin polish
- Removed duplicate Admin wording in the header when Admin mode is enabled.
- Test Tools status text no longer shifts the toggle when the state changes.
- Bug reports can be submitted repeatedly without leaving the form; reports are stored in Firestore `bugReports`.
- Registration and Profile now reject duplicate display names (case-insensitive).
- Profile checks email availability before requesting an email change and now clearly distinguishes a pending verification request from a saved email change.


### Final UI/account polish
- Profile validation errors are shown in red while successful account messages remain green.
- Removed the version badge from the application header.
- Season chart player selection is now a compact dropdown suitable for larger player groups.
- Admin now shows the current number of submitted bug reports and links to an in-app bug-report list.
