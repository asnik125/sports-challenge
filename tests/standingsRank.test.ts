import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { compareStandings, rankPlayers } from "../lib/standingsRank";

describe("Shared standings ranking", () => {
  it("orders by points → attempts → accuracy → displayName", () => {
    const ranked = rankPlayers([
      { id: "c", displayName: "Cara", points: 5, attempts: 8, accuracy: 50 },
      { id: "a", displayName: "Alice", points: 8, attempts: 10, accuracy: 80 },
      { id: "b", displayName: "Bob", points: 8, attempts: 10, accuracy: 80 },
      { id: "d", displayName: "Dana", points: 8, attempts: 12, accuracy: 66 },
      { id: "e", displayName: "Eve", points: 8, attempts: 10, accuracy: 90 },
    ]);

    assert.deepEqual(
      ranked.map(r => r.displayName),
      ["Dana", "Eve", "Alice", "Bob", "Cara"]
    );
    assert.deepEqual(
      ranked.map(r => r.rank),
      [1, 2, 3, 4, 5]
    );
  });

  it("compareStandings matches the documented tie-break contract", () => {
    assert.ok(
      compareStandings(
        { id: "1", displayName: "A", points: 2, attempts: 2, accuracy: 100 },
        { id: "2", displayName: "B", points: 1, attempts: 2, accuracy: 50 }
      ) < 0
    );
    assert.ok(
      compareStandings(
        { id: "1", displayName: "A", points: 2, attempts: 3, accuracy: 50 },
        { id: "2", displayName: "B", points: 2, attempts: 2, accuracy: 100 }
      ) < 0
    );
    assert.ok(
      compareStandings(
        { id: "1", displayName: "A", points: 2, attempts: 2, accuracy: 100 },
        { id: "2", displayName: "B", points: 2, attempts: 2, accuracy: 50 }
      ) < 0
    );
    assert.ok(
      compareStandings(
        { id: "1", displayName: "Alice", points: 2, attempts: 2, accuracy: 100 },
        { id: "2", displayName: "Bob", points: 2, attempts: 2, accuracy: 100 }
      ) < 0
    );
  });
});
