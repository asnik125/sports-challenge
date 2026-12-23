import type { WeeklyRecapFacts } from "@/lib/weeklyRecapFacts";
import { toneWritingInstructions, type RecapTone } from "@/lib/weeklyRecapTone";

export const WEEKLY_RECAP_MODEL = "gpt-5.6-luna";

const SYSTEM_INSTRUCTIONS = [
  "You write short Weekly Standings Recaps for a private NFL picks game called Sports Challenge.",
  "You receive a JSON object of already-calculated facts. Treat that JSON as the only source of truth.",
  "You must NOT calculate standings, winners, ranks, streaks, scores, or records yourself.",
  "You must NOT invent players, scores, ranks, streaks, injuries, game events, or any fact not present in the JSON.",
  "You may choose which supplied facts make the best short story; you do not need to mention every statistic.",
  "Prefer 2–4 short paragraphs or a tight cluster of short paragraphs. Entertaining but accurate.",
  "Write in English. Do not include markdown headings, bullet lists, or JSON.",
  "Do not mention that you are an AI or that facts were precomputed.",
  "CRITICAL TIE RULES:",
  "When a fact has tied:true, or lists multiple players as co-leaders / co-winners / joint best / joint worst, describe them as tied.",
  "Never treat array order, displayRank, or table sort position as evidence that one otherwise equal player finished uniquely ahead of or behind another.",
  "If gapPoints is 0, or leaders are tied, do NOT describe a competitive gap (e.g. do not say zero points separate first from second). Use natural tie language such as 'five players are tied for the lead'.",
  "If bestActiveWeekly.tied or worstActiveWeekly.tied is true, name the group — do not crown a single best/worst player from list order.",
].join(" ");

export function buildWeeklyRecapPrompt(facts: WeeklyRecapFacts, tone: RecapTone): {
  instructions: string;
  input: string;
} {
  return {
    instructions: `${SYSTEM_INSTRUCTIONS} ${toneWritingInstructions(tone)}`,
    input: [
      "Write a Weekly Standings Recap using only these facts:",
      JSON.stringify(facts),
    ].join("\n\n"),
  };
}

/**
 * Extract a single recap string from a Responses API payload.
 *
 * IMPORTANT: content parts with type "output_text" include a `.text` field.
 * Collect each part once — do not push both on generic `.text` and again on
 * `type === "output_text"`, or the recap will be duplicated end-to-end.
 */
export function extractOutputText(payload: any): string {
  if (typeof payload?.output_text === "string" && payload.output_text.trim()) {
    return payload.output_text.trim();
  }

  const chunks: string[] = [];
  const output = Array.isArray(payload?.output) ? payload.output : [];
  for (const item of output) {
    // Skip non-message items (reasoning, etc.) that are not assistant output.
    if (item?.type && item.type !== "message") continue;
    const content = Array.isArray(item?.content) ? item.content : [];
    for (const part of content) {
      const text =
        typeof part?.text === "string"
          ? part.text.trim()
          : typeof part?.output_text === "string"
            ? part.output_text.trim()
            : "";
      if (!text) continue;
      // Prefer explicit output_text parts; still accept plain text parts once.
      if (part?.type && part.type !== "output_text" && part.type !== "text") continue;
      chunks.push(text);
    }
  }

  return chunks.join("\n\n").trim();
}

/**
 * Server-only OpenAI Responses API call. Never import from client components.
 * Makes exactly one HTTP request per invocation.
 */
export async function generateWeeklyRecapText(opts: {
  facts: WeeklyRecapFacts;
  tone: RecapTone;
  apiKey?: string;
  fetchImpl?: typeof fetch;
}): Promise<{ text: string; model: string; requestCount: number }> {
  const apiKey = opts.apiKey ?? process.env.OPENAI_API_KEY;
  const qaMock =
    opts.apiKey === undefined &&
    !process.env.OPENAI_API_KEY &&
    process.env.NEXT_PUBLIC_USE_FIREBASE_EMULATOR === "true" &&
    String(process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || process.env.FIREBASE_ADMIN_PROJECT_ID || "").startsWith("demo-");
  if (qaMock) {
    const leader = opts.facts?.seasonLeaders?.players?.[0]?.displayName
      || opts.facts?.weeklyWinners?.players?.[0]?.displayName
      || "the weekly leader";
    return {
      text: `QA MOCK RECAP: Week ${opts.facts.weekNumber} is complete. ${leader} is featured in this ${opts.tone} recap.`,
      model: "qa-mock",
      requestCount: 0,
    };
  }
  if (!apiKey) {
    throw Object.assign(new Error("OpenAI API key is not configured."), { status: 503 });
  }

  const { instructions, input } = buildWeeklyRecapPrompt(opts.facts, opts.tone);
  const fetchImpl = opts.fetchImpl ?? fetch;
  let requestCount = 0;

  let response: Response;
  try {
    requestCount += 1;
    response = await fetchImpl("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: WEEKLY_RECAP_MODEL,
        instructions,
        input,
      }),
    });
  } catch (error: any) {
    throw Object.assign(
      new Error(error?.message || "OpenAI network request failed."),
      { status: 503, requestCount }
    );
  }

  const payload = await response.json().catch(() => ({}));

  if (!response.ok) {
    const message =
      payload?.error?.message ||
      payload?.message ||
      `OpenAI request failed (${response.status}).`;
    throw Object.assign(new Error(message), {
      status: response.status === 429 ? 503 : 502,
      requestCount,
    });
  }

  const text = extractOutputText(payload);
  if (!text) {
    throw Object.assign(new Error("OpenAI returned an empty or invalid recap."), {
      status: 502,
      requestCount,
    });
  }

  return { text, model: WEEKLY_RECAP_MODEL, requestCount };
}
