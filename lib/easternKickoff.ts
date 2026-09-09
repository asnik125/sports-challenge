const EASTERN_TZ = "America/New_York";

/** Offset of `timeZone` from UTC at `date`, in milliseconds (positive = east of UTC). */
function getTimeZoneOffsetMs(timeZone: string, date: Date): number {
  const dtf = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
  const parts: Record<string, string> = {};
  for (const part of dtf.formatToParts(date)) {
    if (part.type !== "literal") parts[part.type] = part.value;
  }
  const asUtc = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(parts.hour) % 24,
    Number(parts.minute),
    Number(parts.second)
  );
  return asUtc - date.getTime();
}

/**
 * nflverse gameday + gametime are Eastern wall-clock values.
 * Convert via IANA America/New_York so EDT/EST transitions are correct.
 */
export function toIsoKickoff(gameday: string, gametime: string): string | null {
  if (!gameday || !gametime) return null;

  const [year, month, day] = gameday.split("-").map(Number);
  const [hour, minute] = gametime.split(":").map(Number);
  if (![year, month, day, hour, minute].every(Number.isFinite)) return null;

  const wallAsUtc = Date.UTC(year, month - 1, day, hour, minute, 0);
  let offset = getTimeZoneOffsetMs(EASTERN_TZ, new Date(wallAsUtc));
  let utcMs = wallAsUtc - offset;

  const offsetAgain = getTimeZoneOffsetMs(EASTERN_TZ, new Date(utcMs));
  if (offsetAgain !== offset) {
    utcMs = wallAsUtc - offsetAgain;
  }

  return new Date(utcMs).toISOString();
}
