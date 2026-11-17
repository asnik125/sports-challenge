/**
 * Admin schedule preview/edit zone for Sports Challenge.
 *
 * British Columbia adopted permanent Pacific Time (PCT, UTC−7) after the final
 * spring-forward on 2026-03-08 and did not fall back on 2026-11-01.
 * Node/ICU `America/Vancouver` may still model the obsolete US-style November
 * fall-back to UTC−8, so this module overrides that after the PCT effective time.
 */
export const ADMIN_SCHEDULE_TIME_ZONE = "America/Vancouver";

/** Permanent BC Pacific Time offset (UTC−7). */
export const BC_PCT_OFFSET_MS = -7 * 60 * 60 * 1000;

/**
 * Approx. UTC instant of BC's final spring-forward (2026-03-08 03:00 PDT).
 * From this point forward, admin schedule math uses permanent UTC−7.
 */
export const BC_PERMANENT_PCT_FROM_MS = Date.UTC(2026, 2, 8, 10, 0, 0);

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
 * Admin-schedule offset for an instant or wall-clock probe.
 * Uses permanent UTC−7 once BC PCT is in effect; otherwise IANA Vancouver.
 */
export function getAdminScheduleOffsetMs(date: Date): number {
  if (date.getTime() >= BC_PERMANENT_PCT_FROM_MS) {
    return BC_PCT_OFFSET_MS;
  }
  return getTimeZoneOffsetMs(ADMIN_SCHEDULE_TIME_ZONE, date);
}

function asDate(value: Date | number | string): Date | null {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isFinite(date.getTime()) ? date : null;
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function abbreviationForOffset(offsetMs: number, date: Date): string {
  if (offsetMs === BC_PCT_OFFSET_MS && date.getTime() >= BC_PERMANENT_PCT_FROM_MS) {
    return "PCT";
  }
  return new Intl.DateTimeFormat("en-US", {
    timeZone: ADMIN_SCHEDULE_TIME_ZONE,
    timeZoneName: "short",
  })
    .formatToParts(date)
    .find(part => part.type === "timeZoneName")?.value || "PT";
}

/**
 * Convert a Vancouver wall-clock `YYYY-MM-DDTHH:mm` (datetime-local)
 * into a UTC ISO string. Returns null when the input is missing or invalid.
 */
export function vancouverDateTimeLocalToIso(local: string): string | null {
  const trimmed = String(local || "").trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(trimmed);
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  if (![year, month, day, hour, minute].every(Number.isFinite)) return null;
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59) return null;

  const wallAsUtc = Date.UTC(year, month - 1, day, hour, minute, 0);
  let offset = getAdminScheduleOffsetMs(new Date(wallAsUtc));
  let utcMs = wallAsUtc - offset;

  const offsetAgain = getAdminScheduleOffsetMs(new Date(utcMs));
  if (offsetAgain !== offset) {
    utcMs = wallAsUtc - offsetAgain;
  }

  const resolved = new Date(utcMs);
  if (!Number.isFinite(resolved.getTime())) return null;
  return resolved.toISOString();
}

/** `datetime-local` value for an instant in admin Vancouver/PCT wall time. */
export function toVancouverDateTimeLocal(value: Date | number | string): string | null {
  const date = asDate(value);
  if (!date) return null;

  const offset = getAdminScheduleOffsetMs(date);
  const wall = new Date(date.getTime() + offset);
  return `${wall.getUTCFullYear()}-${pad2(wall.getUTCMonth() + 1)}-${pad2(wall.getUTCDate())}T${pad2(wall.getUTCHours())}:${pad2(wall.getUTCMinutes())}`;
}

/** Kickoff label in Vancouver/PCT wall time (PST/PDT before PCT, then PCT). */
export function formatVancouverKickoff(value: Date | number | string): string {
  const date = asDate(value);
  if (!date) return "Invalid date";

  const offset = getAdminScheduleOffsetMs(date);
  const wall = new Date(date.getTime() + offset);
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const hour24 = wall.getUTCHours();
  const minute = pad2(wall.getUTCMinutes());
  const hour12 = hour24 % 12 || 12;
  const ampm = hour24 < 12 ? "AM" : "PM";
  const abbr = abbreviationForOffset(offset, date);
  return `${months[wall.getUTCMonth()]} ${wall.getUTCDate()}, ${wall.getUTCFullYear()}, ${hour12}:${minute} ${ampm} ${abbr}`;
}
