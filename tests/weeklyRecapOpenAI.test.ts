import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildWeeklyRecapPrompt,
  extractOutputText,
  generateWeeklyRecapText,
  WEEKLY_RECAP_MODEL,
} from "../lib/weeklyRecapOpenAI";
import {
  DEFAULT_RECAP_TONE,
  isRecapTone,
  parseRecapTone,
  toneWritingInstructions,
  type RecapTone,
} from "../lib/weeklyRecapTone";
import {
  persistRecapDraft,
  publishRecapDraft,
  saveEditedRecapDraft,
  WEEKLY_RECAPS_COLLECTION,
} from "../lib/weeklyRecapPersist";
import type { WeeklyRecapFacts } from "../lib/weeklyRecapFacts";

const sampleFacts = {
  weekNumber: 1,
  seasonId: "s1",
  roundId: "r1",
  roundName: "Week 1",
  gameCount: 1,
  finalGameCount: 1,
  tiedFinalGameCount: 0,
  visiblePlayerCount: 1,
  weeklyStandings: [],
  weeklyWinners: {
    tied: false,
    count: 1,
    points: 2,
    players: [{ playerId: "a", displayName: "Alice", displayRank: 1 }],
  },
  bestActiveWeekly: null,
  worstActiveWeekly: null,
  missedWeekPlayers: [],
  zeroCorrectWithPicks: [],
  unusuallyStrong: [],
  unusuallyWeak: [],
  seasonStandingsThroughWeek: [],
  seasonLeaders: {
    tied: false,
    count: 1,
    points: 2,
    players: [{ playerId: "a", displayName: "Alice", displayRank: 1 }],
  },
  previousSeasonStandings: null,
  previousSeasonLeaders: null,
  seasonLeaderChanged: null,
  biggestClimb: null,
  biggestDrop: null,
  closeRaceAtTop: null,
  participationStreaks: [],
  notableSignals: ["weekly_winner", "week_one_no_prior_movement"],
  narrativeGuards: {
    displayRankIsNotUniquePlaceWhenTied: true as const,
    treatZeroPointGapAsTie: true as const,
  },
} satisfies WeeklyRecapFacts;

describe("Weekly recap tone", () => {
  it("defaults to balanced", () => {
    assert.equal(DEFAULT_RECAP_TONE, "balanced");
  });

  for (const tone of ["serious", "balanced", "playful", "savage"] as RecapTone[]) {
    it(`${tone} tone is valid and included in prompt instructions`, () => {
      assert.equal(isRecapTone(tone), true);
      assert.equal(parseRecapTone(tone), tone);
      const prompt = buildWeeklyRecapPrompt(sampleFacts, tone);
      assert.match(prompt.instructions, new RegExp(`Tone: ${tone[0].toUpperCase()}${tone.slice(1)}`, "i"));
      assert.ok(toneWritingInstructions(tone).length > 20);
      assert.ok(prompt.input.includes('"weekNumber":1'));
    });
  }

  it("tone differentiation remains intact across styles", () => {
    const serious = toneWritingInstructions("serious");
    const balanced = toneWritingInstructions("balanced");
    const playful = toneWritingInstructions("playful");
    const savage = toneWritingInstructions("savage");
    assert.match(serious, /sports-journalism/i);
    assert.match(balanced, /light humor/i);
    assert.match(playful, /energetic and humorous/i);
    assert.match(savage, /roasting and banter/i);
    assert.notEqual(serious, balanced);
    assert.notEqual(playful, savage);
  });

  it("invalid/unrecognized tone is rejected by parseRecapTone", () => {
    assert.equal(parseRecapTone("chaotic"), null);
    assert.equal(parseRecapTone(""), null);
    assert.equal(parseRecapTone(undefined), null);
    assert.equal(parseRecapTone(2), null);
  });
});

describe("Responses API output parsing (duplication regression)", () => {
  const paragraph = "Alice took the week. Bob stumbled. Cara sat out.";

  it("does not duplicate when content part has type output_text and text", () => {
    const payload = {
      output: [
        {
          type: "message",
          content: [{ type: "output_text", text: paragraph }],
        },
      ],
    };
    const text = extractOutputText(payload);
    assert.equal(text, paragraph);
    assert.equal(text.split(paragraph).length - 1, 1);
  });

  it("prefers top-level output_text once", () => {
    const payload = {
      output_text: paragraph,
      output: [
        {
          type: "message",
          content: [{ type: "output_text", text: paragraph }],
        },
      ],
    };
    assert.equal(extractOutputText(payload), paragraph);
  });

  it("one Generate action → one OpenAI HTTP request → one recap body", async () => {
    let requestCount = 0;
    const result = await generateWeeklyRecapText({
      facts: sampleFacts,
      tone: "balanced",
      apiKey: "test-key",
      fetchImpl: (async () => {
        requestCount += 1;
        return {
          ok: true,
          status: 200,
          json: async () => ({
            output: [
              {
                type: "message",
                content: [{ type: "output_text", text: paragraph }],
              },
            ],
          }),
        } as Response;
      }) as typeof fetch,
    });

    assert.equal(requestCount, 1);
    assert.equal(result.requestCount, 1);
    assert.equal(result.text, paragraph);
    assert.equal(result.text.split(paragraph).length - 1, 1);
  });
});

describe("Weekly recap OpenAI client", () => {
  it("uses gpt-5.6-luna Responses API and returns text", async () => {
    let calledUrl = "";
    let calledBody: any = null;
    const result = await generateWeeklyRecapText({
      facts: sampleFacts,
      tone: "playful",
      apiKey: "test-key",
      fetchImpl: (async (url, init) => {
        calledUrl = String(url);
        calledBody = JSON.parse(String(init?.body || "{}"));
        return {
          ok: true,
          status: 200,
          json: async () => ({ output_text: "Alice took Week 1 with two correct picks." }),
        } as Response;
      }) as typeof fetch,
    });

    assert.equal(calledUrl, "https://api.openai.com/v1/responses");
    assert.equal(calledBody.model, WEEKLY_RECAP_MODEL);
    assert.equal(WEEKLY_RECAP_MODEL, "gpt-5.6-luna");
    assert.match(calledBody.instructions, /Tone: Playful/);
    assert.equal(result.text, "Alice took Week 1 with two correct picks.");
    assert.equal(result.requestCount, 1);
  });

  it("OpenAI failure does not return text", async () => {
    await assert.rejects(
      () =>
        generateWeeklyRecapText({
          facts: sampleFacts,
          tone: "balanced",
          apiKey: "test-key",
          fetchImpl: (async () =>
            ({
              ok: false,
              status: 429,
              json: async () => ({ error: { message: "quota exceeded" } }),
            }) as Response) as typeof fetch,
        }),
      /quota exceeded/
    );
  });

  it("empty/invalid OpenAI response is rejected", async () => {
    await assert.rejects(
      () =>
        generateWeeklyRecapText({
          facts: sampleFacts,
          tone: "serious",
          apiKey: "test-key",
          fetchImpl: (async () =>
            ({
              ok: true,
              status: 200,
              json: async () => ({ output: [] }),
            }) as Response) as typeof fetch,
        }),
      /empty or invalid/
    );
  });

  it("missing API key fails without calling fetch", async () => {
    let called = false;
    await assert.rejects(
      () =>
        generateWeeklyRecapText({
          facts: sampleFacts,
          tone: "balanced",
          apiKey: "",
          fetchImpl: (async () => {
            called = true;
            return { ok: true, status: 200, json: async () => ({}) } as Response;
          }) as typeof fetch,
        }),
      /API key/
    );
    assert.equal(called, false);
  });

  it("QA emulator mock returns deterministic recap text without calling OpenAI", async () => {
    const previousEmulator = process.env.NEXT_PUBLIC_USE_FIREBASE_EMULATOR;
    const previousProject = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
    const previousKey = process.env.OPENAI_API_KEY;
    process.env.NEXT_PUBLIC_USE_FIREBASE_EMULATOR = "true";
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID = "demo-sports-challenge-qa";
    delete process.env.OPENAI_API_KEY;
    let called = false;
    try {
      const result = await generateWeeklyRecapText({
        facts: sampleFacts,
        tone: "balanced",
        fetchImpl: (async () => {
          called = true;
          return { ok: true, status: 200, json: async () => ({}) } as Response;
        }) as typeof fetch,
      });
      assert.equal(called, false);
      assert.equal(result.model, "qa-mock");
      assert.equal(result.requestCount, 0);
      assert.match(result.text, /QA MOCK RECAP/);
      assert.match(result.text, /Alice/);
    } finally {
      if (previousEmulator === undefined) delete process.env.NEXT_PUBLIC_USE_FIREBASE_EMULATOR;
      else process.env.NEXT_PUBLIC_USE_FIREBASE_EMULATOR = previousEmulator;
      if (previousProject === undefined) delete process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
      else process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID = previousProject;
      if (previousKey === undefined) delete process.env.OPENAI_API_KEY;
      else process.env.OPENAI_API_KEY = previousKey;
    }
  });
});

describe("Weekly recap persist isolation", () => {
  function fakeDb(existingData: Record<string, unknown> | null) {
    const writes: Array<{ collection: string; id: string; data: any }> = [];
    const db = {
      collection(name: string) {
        return {
          doc(id: string) {
            return {
              async get() {
                if (!existingData) return { exists: false, data: () => undefined };
                return { exists: true, data: () => ({ ...existingData }) };
              },
              async set(data: any) {
                writes.push({ collection: name, id, data });
              },
            };
          },
        };
      },
    };
    return { db, writes };
  }

  it("writes only weeklyRecaps and preserves publishedText on regenerate", async () => {
    const { db, writes } = fakeDb({
      status: "published",
      publishedText: "Old published recap",
      publishedTone: "balanced",
      publishedAt: "ts",
      publishedBy: "admin1",
    });

    const saved = await persistRecapDraft(db as any, {
      roundId: "r1",
      seasonId: "s1",
      weekNumber: 1,
      draftText: "New draft text",
      facts: sampleFacts,
      tone: "savage",
      model: WEEKLY_RECAP_MODEL,
      generatedBy: "admin2",
    });

    assert.equal(writes.length, 1);
    assert.equal(writes[0].collection, WEEKLY_RECAPS_COLLECTION);
    assert.equal(writes[0].data.draftText, "New draft text");
    assert.equal(writes[0].data.publishedText, "Old published recap");
    assert.equal(saved.publishedText, "Old published recap");
    assert.equal(saved.status, "published");
  });

  it("manually edited draft → Publish publishes exactly the edited text", async () => {
    const { db, writes } = fakeDb({
      status: "draft",
      draftText: "AI original",
      tone: "balanced",
      publishedText: null,
    });

    const result = await publishRecapDraft(db as any, {
      roundId: "r1",
      draftText: "  Admin edited weekly recap  ",
      publishedBy: "admin1",
    });

    assert.equal(result.publishedText, "Admin edited weekly recap");
    assert.equal(writes[0].data.publishedText, "Admin edited weekly recap");
  });

  it("empty edited draft → Publish rejected", async () => {
    const { db, writes } = fakeDb({
      status: "draft",
      draftText: "AI original",
      publishedText: null,
    });

    await assert.rejects(
      () =>
        publishRecapDraft(db as any, {
          roundId: "r1",
          draftText: "   \n\t  ",
          publishedBy: "admin1",
        }),
      /empty/
    );
    assert.equal(writes.length, 0);
  });

  it("editing draft does not alter existing publishedText", async () => {
    const { db, writes } = fakeDb({
      status: "published",
      draftText: "Old draft",
      publishedText: "Frozen published",
      publishedTone: "playful",
    });

    const saved = await saveEditedRecapDraft(db as any, {
      roundId: "r1",
      draftText: "Hand-edited draft only",
      updatedBy: "admin1",
    });

    assert.equal(saved.publishedText, "Frozen published");
    assert.equal(writes[0].data.publishedText, "Frozen published");
  });

  it("regenerating draft does not alter existing publishedText", async () => {
    const { db, writes } = fakeDb({
      status: "published",
      publishedText: "Frozen published",
      publishedTone: "balanced",
    });

    const saved = await persistRecapDraft(db as any, {
      roundId: "r1",
      seasonId: "s1",
      weekNumber: 1,
      draftText: "Brand new AI draft",
      facts: sampleFacts,
      tone: "serious",
      model: WEEKLY_RECAP_MODEL,
      generatedBy: "admin2",
    });

    assert.equal(saved.publishedText, "Frozen published");
    assert.equal(writes[0].data.publishedText, "Frozen published");
  });
});

describe("Weekly recap edit path does not use OpenAI", () => {
  it("save-draft and publish route sources never import OpenAI", async () => {
    const fs = await import("node:fs/promises");
    const path = await import("node:path");
    const root = process.cwd();
    const saveDraft = await fs.readFile(
      path.join(root, "app/api/admin/recaps/save-draft/route.ts"),
      "utf8"
    );
    const publish = await fs.readFile(
      path.join(root, "app/api/admin/recaps/publish/route.ts"),
      "utf8"
    );
    const persist = await fs.readFile(path.join(root, "lib/weeklyRecapPersist.ts"), "utf8");
    assert.equal(saveDraft.includes("weeklyRecapOpenAI"), false);
    assert.equal(publish.includes("weeklyRecapOpenAI"), false);
    assert.equal(persist.includes("weeklyRecapOpenAI"), false);
    assert.ok(publish.includes("draftText"));
  });
});
