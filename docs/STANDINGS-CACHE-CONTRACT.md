# Weekly standings cache contract

Phase 3 owns automatic cache updates. Standings reads the authenticated
server cache path and does not fall back to the legacy pick scan.

## Documents

- `standingsCache/{seasonId}`: season metadata
- `standingsCache/{seasonId}/weeks/{roundId}`: one recomputed week
- `standingsCache/{seasonId}/pending/{pendingId}`: durable invalidation queue
- `standingsCache/{seasonId}/recapFacts/{roundId}`: reusable recap facts

Cache documents are server-owned. Client reads and writes are denied.

## Revision

- `schemaVersion` is currently `3`.
- Season `revision` increments on every successful cache mutation.
- Each week has its own `revision`. Updating one week increments only that
  week's revision and the season mutation counter.
- Other weeks keep their previous revisions and remain valid.
- `weekRevisions[roundId]` must match the week document `revision`.
- A cache hit is valid only when schema matches, `pendingCount` is 0, the
  requested week is not in `staleRoundIds`, week revisions match, and the
  season clock has not passed `nextKickoffMs`.

## Derived views

Season standings, rank movement, and chart points are derived from weekly
cached metrics. Individual weeks are recomputed from that week's games and
picks with the existing scoring helpers. Pick saves update submitted counts
only. The cache stores aggregates only. It does not store `selectedTeamId`.

## Invalidation

A successful source write first records a pending operation, then writes the
source document, then applies the cache update, then clears pending. If the
process stops after the source write, the pending record remains and the next
cache read recovers it. Client writes to picks, games, rounds, seasons, and
scoring-relevant profile fields are denied so those mutations cannot bypass
the cache.

Triggers:

- pick create: increment submitted counts for that week
- pick change: refresh that week's revision without changing other weeks
- game result, kickoff, create, or delete: recompute the affected week
- NFL sync: recompute each affected week
- round published or TEST `testOpenAt` change: recompute the affected week
- TEST `testNow` change: recover weeks whose clock visibility changed
- profile create, hide, unhide, rename, or delete: rebuild season cache rows

## Recovery

Missing or schema-mismatched cache triggers one bounded season rebuild.
Stale weeks are recomputed individually, up to 18 weeks. Standings returns an
explicit error if recovery fails. It does not fall back to the legacy pick scan.

Concurrent recovery uses a short season lock. Concurrent cache misses wait for
the in-flight rebuild instead of starting another full-season scan. Concurrent
pick updates use a transaction on the week and season metadata documents.
Player requests never fall back to the legacy pick scan.

## Isolation and privacy

- LIVE and TEST caches are separate season documents.
- Future-pick selections stay unreadable to other players.
- Active-week Picks Made uses submitted-pick counts only.
- Completed-week details return selections only after the week is completed.
- Hidden players remain excluded by the existing directory filter at read time.

## Recap facts

Generated recap facts are stored with a `sourceKey` derived from week
revisions, week fingerprints, and `profileRevision`. Repeated generation
reuses facts when the source key is unchanged. Generation, draft, and publish
behavior stay the same.

Published recap text is part of the cached Standings session. Client writes to
`weeklyRecaps` are denied. Recap generate, draft, and publish go through Admin
APIs. Publish refreshes the cached session. A cache hit also compares a
published-recap fingerprint and refreshes the session when published recap
content changed, so Standings cannot keep showing a permanently stale recap.
