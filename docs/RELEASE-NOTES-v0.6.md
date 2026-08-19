# Sports Challenge v0.6 — End-of-Day Baseline

## Added

- Admin → Players.
- Make Player an Admin.
- Remove Admin role from another Admin.
- Protection against self-demotion.
- Protection against removing the final Admin.
- Live role updates while users are signed in.
- Version badge remains visible in the application header.
- Developer, user, and agent-handoff documentation.

## UI cleanup

Season standings and performance graph no longer show unnecessary horizontal scrollbars on normal desktop screens.

Horizontal scrolling is enabled only on narrower viewports where the content genuinely does not fit.

## Carry-forward features

This baseline retains:
- TEST/LIVE season simulation,
- NFL schedule and historical result import,
- effective Test Clock,
- Picks locking,
- Week/Season standings,
- player week details,
- 18-week multi-player performance graph,
- global notification schedule settings,
- profile email opt-out,
- TEST UI isolation flag.

## Deferred

- actual email delivery,
- Firebase Authentication user create/delete/reset management,
- additional sports leagues,
- playoff/champion-pick mode.
