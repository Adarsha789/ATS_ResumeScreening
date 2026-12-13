/** Small text helpers matching what the Django templates did. */

/** Django's slugify: ASCII-fold, drop punctuation, lowercase, collapse spaces and dashes. */
export function slugify(value: string): string {
  return value.normalize("NFKD").replace(/[\u0080-\uffff]/g, "")
    .replace(/[^\w\s-]/g, "").trim().toLowerCase()
    .replace(/[-\s]+/g, "-").replace(/^[-_]+|[-_]+$/g, "");
}

export function randomString(length: number): string {
  const alphabet = "abcdefghijklmnopqrstuvwxyz0123456789";
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
}

export function truncateChars(text: string, n: number): string {
  const chars = [...text];
  return chars.length > n ? chars.slice(0, n - 1).join("") + "…" : text;
}

export function truncateWords(text: string, n: number): string {
  const words = text.split(/\s+/).filter(Boolean);
  return words.length > n ? words.slice(0, n).join(" ") + " …" : words.join(" ");
}

export const pluralize = (n: number, suffix = "s") => (n === 1 ? "" : suffix);

/** Python's "{:,}" for integers. */
export const thousands = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 0 });

/** Like Django's floatformat:"-1": 3 -> "3", 2.5 -> "2.5". */
export const floatFormat = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

/** 0..1 -> integer percent. */
export const pct = (value: unknown) => {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
};

const UNITS: [number, string][] = [[365 * 86400, "year"], [30 * 86400, "month"], [7 * 86400, "week"],
  [86400, "day"], [3600, "hour"], [60, "minute"]];

/** Django's timesince: the largest unit, plus the next one when non-zero ("2 days, 3 hours"). */
export function timeSince(date: Date, now = new Date()): string {
  let seconds = Math.max(0, Math.floor((now.getTime() - date.getTime()) / 1000));
  const parts: string[] = [];
  for (let i = 0; i < UNITS.length && parts.length < 2; i++) {
    const [size, unit] = UNITS[i];
    const count = Math.floor(seconds / size);
    if (count > 0) {
      parts.push(`${count}\u00a0${unit}${pluralize(count)}`);
      seconds -= count * size;
    } else if (parts.length) break;
  }
  return parts.length ? parts.join(", ") : "0\u00a0minutes";
}

export function formatDate(date: Date | string, timeZone: string, withTime = false): string {
  const d = typeof date === "string" ? new Date(`${date}T00:00:00Z`) : date;
  const opts: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: "numeric",
    timeZone: typeof date === "string" ? "UTC" : timeZone };
  if (withTime) Object.assign(opts, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  return new Intl.DateTimeFormat("en-GB", opts).format(d);
}

/** Today's date (YYYY-MM-DD) in the site's time zone. */
export function todayIso(timeZone: string, now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}
