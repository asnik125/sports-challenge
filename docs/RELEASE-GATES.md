# Final release gates

These steps apply to the weekly standings cache release. Production smoke tests
are read-only unless a later approval explicitly allows writes.

## Safe deployment sequence

Old browser tabs still running the previous app write picks and results directly
to Firestore. Those writes would bypass cache invalidation if they happened
during the first cache backfill.

Deploy in this order:

1. Deploy the new Firestore rules first. Client writes to picks, games, rounds,
   seasons, scoring-relevant profile fields, and `weeklyRecaps` are denied.
   Old tabs can no longer save picks or results, so they cannot stale the cache
   during backfill.
2. Deploy the new application, including pick/result/recap APIs and the
   Standings cache read path.
3. Ask signed-in users to refresh. Until they refresh, old tabs can still read
   current data, but pick and result saves fail closed.
4. Backfill the cache by loading Standings once per LIVE and TEST season, or by
   running the authenticated cache read that rebuilds a missing cache.
5. Confirm cache documents exist and Standings loads from `/api/standings/cache`.
6. Run the read-only Production smoke tests below.

There is a short write outage between the rules deploy and the user refresh.
That outage is required so old tabs cannot write scoring data while the cache
is being created.

Do not deploy the new UI before the new rules. Do not backfill the cache while
old rules still allow direct client scoring writes.

## Production smoke tests

Default Production smoke tests are read-only. Do not change real match results,
player picks, or published recaps unless a later approval explicitly allows
those writes.

Read-only checks:

- Sign in as a player and confirm Picks, Standings, Rules, and Profile load.
- Confirm Standings shows the current week, season totals, and the published
  recap if one exists.
- Sign in as an admin, turn Admin mode on, and confirm Admin, Results, Recap,
  Players, and Bug reports pages load.
- Confirm browser Console, Network, and server logs show no new errors.

Do not, without explicit approval:

- Save or change a player pick
- Enter or correct a match result
- Generate, edit, publish, or delete a recap
- Hide, rename, or delete a player
- Toggle TEST tools or clean TEST data

## Rollback

If the release must be reversed:

1. Restore application commit `86397aa`.
2. Restore the original live Production Firestore rules from the backup
   restore artifacts. Do not use the `86397aa` rules file; it is not the live
   Production ruleset.
3. Leave current Firestore data in place. Picks and results written by the
   optimized app remain readable by the old app. Historical data restore is
   not required for this rollback.
