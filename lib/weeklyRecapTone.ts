export const RECAP_TONES = ["serious", "balanced", "playful", "savage"] as const;

export type RecapTone = (typeof RECAP_TONES)[number];

export const DEFAULT_RECAP_TONE: RecapTone = "balanced";

export function isRecapTone(value: unknown): value is RecapTone {
  return typeof value === "string" && (RECAP_TONES as readonly string[]).includes(value);
}

/** API contract: unrecognized tones are rejected (UI defaults to balanced). */
export function parseRecapTone(value: unknown): RecapTone | null {
  if (isRecapTone(value)) return value;
  return null;
}

export function toneWritingInstructions(tone: RecapTone): string {
  switch (tone) {
    case "serious":
      return [
        "Tone: Serious.",
        "Write in a sports-journalism style.",
        "Focus on factual analysis of weekly performance, standings, leaders, and movement.",
        "Use very little humor.",
      ].join(" ");
    case "balanced":
      return [
        "Tone: Balanced.",
        "Write a factual sports recap with some personality and occasional light humor.",
      ].join(" ");
    case "playful":
      return [
        "Tone: Playful.",
        "Be more energetic and humorous.",
        "Friendly jokes and playful commentary about good or bad performances are encouraged.",
      ].join(" ");
    case "savage":
      return [
        "Tone: Savage.",
        "Stronger sports-style roasting and banter is allowed, especially around poor picks, collapses, missed opportunities, and ranking drops.",
        "Keep it friendly and clearly about Sports Challenge performance only.",
        "Do not attack personal characteristics, appearance, identity, family, or anything outside the supplied performance facts.",
        "Do not use genuinely abusive language.",
        "Do not invent claims unsupported by the supplied facts.",
      ].join(" ");
  }
}
