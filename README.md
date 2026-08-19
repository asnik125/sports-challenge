# Sports Challenge

Sports Challenge is a multi-player office pick'em application built with Next.js and Firebase.

Current baseline: **v0.6**

## Start locally

```bash
npm install
npm run dev
```

Open:

`http://localhost:3000`

## Documentation

- `docs/USER-GUIDE.md`
- `docs/DEVELOPER-GUIDE.md`
- `docs/AGENT-HANDOFF.md`
- `docs/RELEASE-NOTES-v0.6.md`

## Test tools

During regression testing:

```env
NEXT_PUBLIC_TEST_TOOLS=true
```

For normal use:

```env
NEXT_PUBLIC_TEST_TOOLS=false
```

Restart Next.js after changing the flag.

## Important

If the repository's `firestore.rules` differs from the currently published Firebase rules, publish the repository version before testing the affected features.


## v0.6.2

See `docs/RELEASE-NOTES-v0.6.2.md` and `docs/V0.6.2-SETUP.md`.


## v0.7.0
Tournament scoring, player rules/onboarding, compact developer controls, bug reporting, and standings rank movement.
