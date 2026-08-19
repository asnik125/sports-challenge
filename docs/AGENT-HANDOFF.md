# Sports Challenge — Agent Handoff

## Current baseline

Version: **v0.6**

Sports Challenge is a Firebase / Next.js office pick'em application. NFL is the first implemented league.

The working application currently supports:

- Firebase Email/Password authentication.
- Firestore profiles with `player` and `admin` roles.
- Admin Mode ON/OFF. An Admin behaves as a Player while Admin Mode is OFF.
- NFL team seed with team logos.
- LIVE and TEST seasons.
- Season / week creation.
- NFL weekly schedule preview/import.
- Historical NFL scores for TEST-season simulation.
- Local-time display for every user's browser timezone.
- Picks that lock at effective kickoff.
- Test Clock for TEST seasons.
- Final results and correct/wrong pick calculation.
- Week and season standings.
- Per-player completed-week detail.
- Season performance graph.
- Global reminder schedule configuration.
- Player email-notification opt-out.
- Admin role management (Make Admin / Remove Admin).
- Test UI feature flag.

## Important application rules

### Time

Games store an absolute Firestore Timestamp.

LIVE season:
`effectiveNow = real current time`

TEST season:
`effectiveNow = season.testNow`

The same effective-time logic must be used for:
- open/locked picks,
- result visibility,
- week state,
- standings visibility.

Never implement a second independent clock.

### Pick privacy

A player must not be able to read another player's future pick.

Firestore Rules intentionally prevent reading future picks.

The Standings code therefore queries picks only for games whose effective kickoff has passed. Do not replace this with `getDocs(collection(db, "picks"))`; that will correctly fail with `Missing or insufficient permissions`.

### Week context

Admin → Games uses ONE selected round as the source of truth.

Preview, import, manual game creation, and the actual saved-games table must all refer to the same selected round. A prior bug imported Week 2 into Week 1 and produced 32 games; v0.3.2 fixed this.

### Admin Mode

Role and mode are different concepts.

`role = admin` grants authorization.

`Admin mode ON` exposes editing UI.

Admin Mode is a UX safety feature, not a security boundary. Firestore Rules remain the security boundary.

### Test isolation

`.env.local`:

`NEXT_PUBLIC_TEST_TOOLS=true`

enables TEST seasons and Test Clock.

Set:

`NEXT_PUBLIC_TEST_TOOLS=false`

for normal player use, then restart Next.js.

TEST data remains in Firestore for regression testing.

## Known intentional deferrals

Not yet implemented:
- actual scheduled email sending,
- Admin-side Firebase Authentication account creation,
- deleting Authentication users,
- server-driven password-reset emails,
- additional leagues,
- playoffs/champion-pick mode,
- betting/odds data.

User-management operations that affect Firebase Authentication should use a server-side Firebase Admin SDK rather than browser privileges.

## Current data model

Key collections:

- `profiles`
- `leagues`
- `teams`
- `seasons`
- `rounds`
- `games`
- `picks`
- `settings`

Notification configuration:
`settings/notifications`

## Current testing strategy

NFL 2025 is used as a TEST season.

Historical schedules and scores let the Admin move Test Clock through a real past season and validate:

OPEN → LOCKED → FINAL → standings → next week.

Do not delete this test season merely because production mode hides it.
