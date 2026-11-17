import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { TEST_GAME_RESULT_DELAY_MS } from "../lib/testClock";
import {
  applyPreviewKickoffEdits,
  buildKickoffRevealFields,
  previewKickoffLabel,
  validatePreviewKickoffs,
  withOriginalKickoffs,
} from "../lib/schedulePreviewEdit";
import {
  formatVancouverKickoff,
  getAdminScheduleOffsetMs,
  BC_PCT_OFFSET_MS,
  toVancouverDateTimeLocal,
  vancouverDateTimeLocalToIso,
} from "../lib/vancouverTime";

describe("BC Pacific Time (permanent UTC−7) kickoff conversion", () => {
  it("November 22, 2026 11:00 AM Vancouver → 18:00 UTC (UTC−7 / PCT)", () => {
    // BC did not fall back on Nov 1, 2026; November stays UTC−7.
    // Note: 19:00 UTC would be the obsolete UTC−8/PST mapping and is incorrect.
    assert.equal(vancouverDateTimeLocalToIso("2026-11-22T11:00"), "2026-11-22T18:00:00.000Z");
  });

  it("November 22, 2026 2:25 PM Vancouver → 21:25 UTC (UTC−7 / PCT)", () => {
    assert.equal(vancouverDateTimeLocalToIso("2026-11-22T14:25"), "2026-11-22T21:25:00.000Z");
  });

  it("does not use the obsolete IANA America/Vancouver November fall-back", () => {
    const ianaStillFallsBack =
      new Intl.DateTimeFormat("en-US", {
        timeZone: "America/Vancouver",
        timeZoneName: "longOffset",
        hour: "numeric",
      }).formatToParts(new Date("2026-11-22T18:00:00.000Z"))
        .find(part => part.type === "timeZoneName")?.value?.includes("-08") === true;

    // Document environment: ICU may still advertise GMT-08:00 for America/Vancouver.
    // Admin schedule math must still be UTC−7 regardless.
    assert.equal(getAdminScheduleOffsetMs(new Date("2026-11-22T18:00:00.000Z")), BC_PCT_OFFSET_MS);
    assert.equal(vancouverDateTimeLocalToIso("2026-11-22T11:00"), "2026-11-22T18:00:00.000Z");
    assert.notEqual(vancouverDateTimeLocalToIso("2026-11-22T11:00"), "2026-11-22T19:00:00.000Z");
    assert.equal(typeof ianaStillFallsBack, "boolean");
  });

  it("still uses UTC−7 in late October 2026 (after the final spring-forward)", () => {
    assert.equal(vancouverDateTimeLocalToIso("2026-10-25T10:00"), "2026-10-25T17:00:00.000Z");
  });

  it("round-trips ISO ↔ Vancouver datetime-local in November 2026", () => {
    const iso = "2026-11-22T18:00:00.000Z"; // 11:00 AM PCT
    assert.equal(toVancouverDateTimeLocal(iso), "2026-11-22T11:00");
    assert.equal(vancouverDateTimeLocalToIso(toVancouverDateTimeLocal(iso)!), iso);

    const late = "2026-11-22T21:25:00.000Z"; // 2:25 PM PCT
    assert.equal(toVancouverDateTimeLocal(late), "2026-11-22T14:25");
    assert.equal(vancouverDateTimeLocalToIso(toVancouverDateTimeLocal(late)!), late);
  });

  it("labels November kickoffs as PCT at UTC−7, not PST", () => {
    const label = formatVancouverKickoff("2026-11-22T18:00:00.000Z");
    assert.match(label, /11:00\sAM\sPCT/);
    assert.equal(label.includes("PST"), false);
    assert.match(previewKickoffLabel("2026-11-22T21:25:00.000Z"), /2:25\sPM\sPCT/);
  });

  it("rejects invalid datetime-local values", () => {
    assert.equal(vancouverDateTimeLocalToIso(""), null);
    assert.equal(vancouverDateTimeLocalToIso("not-a-date"), null);
    assert.equal(vancouverDateTimeLocalToIso("2026-11-22"), null);
    assert.equal(vancouverDateTimeLocalToIso("2026-13-40T99:99"), null);
  });
});

describe("Schedule preview kickoff edits preserve exact UTC times", () => {
  const base = withOriginalKickoffs([
    {
      // nflverse stale early window as absolute UTC (1:00 PM ET / EST)
      sourceEventId: "2026_11_JAX_NYG",
      startTime: "2026-11-22T18:00:00.000Z",
      awayTeamId: "nfl-jax",
      homeTeamId: "nfl-nyg",
    },
    {
      // nflverse stale late window as absolute UTC (4:25 PM ET / EST)
      sourceEventId: "2026_11_PIT_PHI",
      startTime: "2026-11-22T21:25:00.000Z",
      awayTeamId: "nfl-pit",
      homeTeamId: "nfl-phi",
    },
    {
      sourceEventId: "2026_11_MIA_BUF",
      startTime: "2026-11-22T18:00:00.000Z",
      awayTeamId: "nfl-mia",
      homeTeamId: "nfl-buf",
    },
  ]);

  it("editing to official flexed Vancouver wall times stores exact UTC instants", () => {
    // Official flex: JAX 4:25 PM ET = 21:25Z = 2:25 PM PCT; PIT 1:00 PM ET = 18:00Z = 11:00 AM PCT.
    const result = applyPreviewKickoffEdits(base, {
      "2026_11_JAX_NYG": "2026-11-22T14:25",
      "2026_11_PIT_PHI": "2026-11-22T11:00",
    });
    assert.equal(result.ok, true);
    if (!result.ok) return;

    const jax = result.games.find(g => g.sourceEventId === "2026_11_JAX_NYG")!;
    const pit = result.games.find(g => g.sourceEventId === "2026_11_PIT_PHI")!;
    const mia = result.games.find(g => g.sourceEventId === "2026_11_MIA_BUF")!;

    assert.equal(jax.startTime, "2026-11-22T21:25:00.000Z");
    assert.equal(jax.kickoffEdited, true);
    assert.equal(pit.startTime, "2026-11-22T18:00:00.000Z");
    assert.equal(pit.kickoffEdited, true);
    // Unedited game keeps the exact original UTC instant (no one-hour shift).
    assert.equal(mia.startTime, "2026-11-22T18:00:00.000Z");
    assert.equal(mia.kickoffEdited, false);
    assert.equal(mia.originalStartTime, "2026-11-22T18:00:00.000Z");
  });

  it("import payload uses edited preview ISO values and reveal = kickoff + 4h", () => {
    const edited = applyPreviewKickoffEdits(base, {
      "2026_11_JAX_NYG": "2026-11-22T14:25",
      "2026_11_PIT_PHI": "2026-11-22T11:00",
    });
    assert.equal(edited.ok, true);
    if (!edited.ok) return;
    assert.equal(validatePreviewKickoffs(edited.games).ok, true);

    for (const game of edited.games) {
      const fields = buildKickoffRevealFields(game.startTime);
      assert.ok(fields);
      assert.equal(fields!.startMs, Date.parse(game.startTime));
      assert.equal(fields!.resultRevealAtMs, fields!.startMs + TEST_GAME_RESULT_DELAY_MS);
      assert.equal(fields!.resultRevealAtMs - fields!.startMs, 4 * 60 * 60 * 1000);
    }

    const jax = edited.games.find(g => g.sourceEventId === "2026_11_JAX_NYG")!;
    const jaxFields = buildKickoffRevealFields(jax.startTime)!;
    assert.equal(new Date(jaxFields.startMs).toISOString(), "2026-11-22T21:25:00.000Z");
    assert.equal(new Date(jaxFields.resultRevealAtMs).toISOString(), "2026-11-23T01:25:00.000Z");
  });

  it("leaves unchanged games untouched when drafts omit them", () => {
    const result = applyPreviewKickoffEdits(base, {
      "2026_11_JAX_NYG": "2026-11-22T14:25",
    });
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.games[1].startTime, base[1].startTime);
    assert.equal(result.games[2].startTime, base[2].startTime);
  });

  it("rejects empty or invalid draft kickoffs without mutating", () => {
    assert.equal(applyPreviewKickoffEdits(base, { "2026_11_JAX_NYG": "  " }).ok, false);
    assert.equal(applyPreviewKickoffEdits(base, { "2026_11_JAX_NYG": "yesterday" }).ok, false);
  });

  it("blocks import when a kickoff ISO is invalid", () => {
    const gate = validatePreviewKickoffs([
      {
        sourceEventId: "bad",
        startTime: "not-iso",
        awayTeamId: "a",
        homeTeamId: "b",
      },
    ]);
    assert.equal(gate.ok, false);
  });
});

describe("resultRevealAt synchronization", () => {
  it("sets resultRevealAt to startTime + 4 hours for import/edit payloads", () => {
    const fields = buildKickoffRevealFields("2026-11-22T21:25:00.000Z");
    assert.ok(fields);
    assert.equal(fields!.startMs, Date.parse("2026-11-22T21:25:00.000Z"));
    assert.equal(fields!.resultRevealAtMs, fields!.startMs + TEST_GAME_RESULT_DELAY_MS);
    assert.equal(fields!.resultRevealAtMs - fields!.startMs, 4 * 60 * 60 * 1000);
  });

  it("returns null for invalid kickoff ISO values", () => {
    assert.equal(buildKickoffRevealFields("nope"), null);
  });
});
