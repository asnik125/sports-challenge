# Sports Challenge — Developer Guide

## Stack

- Next.js 16
- React
- TypeScript
- Firebase Authentication
- Cloud Firestore

## Local start

From the project root:

```bash
npm install
npm run dev
```

Default URL:

`http://localhost:3000`

## Firebase configuration

Firebase web configuration is loaded by `lib/firebase.ts` from `.env.local`.

Do not commit private environment values to a public repository.

## Firestore Rules

The repository includes:

`firestore.rules`

When rules change, copy the complete file into:

Firebase Console → Firestore Database → Rules

and Publish.

Important: Firestore Rules are not only CRUD permissions. They also enforce the effective kickoff boundary for picks.

## Firestore indexes

The repository contains:

`firestore.indexes.json`

The main composite game query requires:

- collection: `games`
- `roundId` ascending
- `startTime` ascending

## Main modules

`lib/data.ts`
Data-access helpers.

`lib/testClock.ts`
Effective-time and TEST-season materialization logic.

`lib/scoring.ts`
Winner and pick-result calculation.

`lib/time.ts`
Local timezone formatting.

`lib/features.ts`
Feature switches such as TEST tools.

`components/AuthProvider.tsx`
Firebase user + live profile-role subscription.

`components/AdminModeProvider.tsx`
Admin UI safety mode.

## Schedule provider

NFL schedule data is normalized through:

`app/api/nfl/schedule/route.ts`

The rest of the application must not depend directly on provider-specific payload fields.

Keep provider replacement isolated to this route whenever possible.

## Scoring

Regular-season scoring currently uses:

- correct pick = 1 correct
- wrong pick = 0
- no pick = no correct
- tied NFL game = excluded from attempts and correct-pick totals

Playoff scoring/champion-pick rules are intentionally separate future work.

## Season performance graph

Standings → Season:

- X axis fixed to Week 1–18
- Y axis fixed to 0–16 correct picks
- future week = blank
- completed week with zero submitted picks = `Missed`, not numerical zero
- player lines are selectable with checkboxes

The graph is responsive. It should not show a scrollbar on a normal desktop viewport; horizontal scrolling is allowed only on genuinely narrow screens.

## Admin players

Admin → Players allows changing `profiles/{uid}.role`.

Safety:
- cannot demote yourself through the UI,
- cannot remove the final Admin,
- confirmation is required.

Firestore Rules authorize Admin profile updates.

Firebase Authentication account creation/deletion is intentionally NOT done here. Use server-side Firebase Admin SDK when implementing those functions.

## Notifications

Admin → Notifications stores a global schedule in:

`settings/notifications`

Players only opt in/out via their Profile.

No email-sending backend is connected yet.

Expected future jobs:
1. Weekly Results message.
2. Pick Reminder message.

The Pick Reminder should inspect each user's missing picks and personalize the message.
