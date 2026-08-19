# Sports Challenge cleanup build

Fixes from the v0.3.1 test session:

1. Standings no longer renders every player under every game. Click a player (or use the player dropdown) to view one player's completed-week picks.
2. Active-week player details are hidden with a clear message until the week is completed.
3. Admin Games has one selected week as the single source of truth. Preview/import/manual add/list all use that same week.
4. Schedule year/week fields were removed from Admin Games. They are derived from the selected season/week, preventing Week 2 preview from being imported into Week 1.
5. Imported games store sourceYear/sourceWeek. Re-importing a week moves/repairs the deterministic ESPN game documents into the correct round without duplicates.
6. Schedule preview is clearly marked PREVIEW ONLY and collapses after import. Manual add is collapsed by default.
7. Picks keeps one week per dropdown; after repairing the earlier wrong import, Week 2 will no longer appear as a continuation of Week 1.

## Repair the current 2025 test data

After starting this build:

1. Admin mode ON → Admin → Games.
2. Select `2025 · Week 2 · TEST` in the single top dropdown.
3. Click `Preview schedule` (or `Preview / repair schedule`).
4. Confirm it says Week 2, then import the 16 games.
   Because imported game IDs are deterministic, the 16 Week 2 games that were accidentally assigned to Week 1 will be moved to Week 2 rather than duplicated.
5. Select Week 1 and, optionally, preview/import it once as well to stamp sourceYear/sourceWeek.
6. Open Test Clock. Expected: Week 1 = 16 games, Week 2 = 16 games.

Test-only UI is intentionally still present in this build because the simulation test is ongoing. It will be isolated/removed from the normal player UI after the test cycle is complete.
