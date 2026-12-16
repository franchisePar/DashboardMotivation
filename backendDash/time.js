// Time zones without dependencies.
//
// - The sheet's timestamps carry no zone. They are read as SHEET_TIMEZONE
//   (default Africa/Casablanca), so each one becomes a real instant.
// - "Today", "yesterday", "this month", hours and weekdays are worked out
//   in the VIEWER's time zone: every request and every socket sends the
//   zone of the device that opened the dashboard. The query code is
//   synchronous, so the zone is set for the duration of one call with
//   inZone(tz, fn).

function validZone(tz) {
  if (!tz || typeof tz !== "string" || tz.length > 64) return null;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return tz;
  } catch {
    return null;
  }
}

const SHEET_TZ = validZone(process.env.SHEET_TIMEZONE) || "Africa/Casablanca";
const DEFAULT_VIEWER_TZ = validZone(process.env.DEFAULT_VIEWER_TIMEZONE) || SHEET_TZ;

let current = DEFAULT_VIEWER_TZ;

/** Run fn with "today" etc. computed in time zone tz (falls back to the default). */
function inZone(tz, fn) {
  const prev = current;
  current = validZone(tz) || DEFAULT_VIEWER_TZ;
  try {
    return fn();
  } finally {
    current = prev;
  }
}

const currentZone = () => current;

const formatters = new Map();
function formatter(tz) {
  if (!formatters.has(tz)) {
    formatters.set(tz, new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hourCycle: "h23",
      year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit",
      weekday: "short",
    }));
  }
  return formatters.get(tz);
}

const WEEKDAYS = { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 };

/** Calendar parts of an instant in a zone. weekday: 0 = Monday. */
function partsOf(date, tz = current) {
  const out = {};
  for (const p of formatter(tz).formatToParts(date)) out[p.type] = p.value;
  return {
    year: +out.year, month: +out.month, day: +out.day,
    hour: +out.hour % 24, minute: +out.minute, second: +out.second,
    weekday: WEEKDAYS[out.weekday] ?? 0,
  };
}

function offsetMs(t, tz) {
  const p = partsOf(new Date(t), tz);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(t / 1000) * 1000;
}

/** Wall-clock time in a zone -> Date (handles daylight-saving changes). */
function zonedDate(year, month, day, hour = 0, minute = 0, second = 0, tz = SHEET_TZ) {
  const guess = Date.UTC(year, month - 1, day, hour, minute, second);
  if (isNaN(guess)) return null;
  const off1 = offsetMs(guess, tz);
  let t = guess - off1;
  const off2 = offsetMs(t, tz);
  if (off2 !== off1) t = guess - off2;
  return new Date(t);
}

const valid = (d) => d instanceof Date && !isNaN(d.getTime());
const pad = (n) => String(n).padStart(2, "0");

/** YYYY-MM-DD of an instant in the viewer's zone. */
function dayKey(date, tz = current) {
  if (!valid(date)) return null;
  const p = partsOf(date, tz);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
}

const hourOf = (date, tz = current) => (valid(date) ? partsOf(date, tz).hour : null);
const weekdayOf = (date, tz = current) => (valid(date) ? partsOf(date, tz).weekday : null);
const todayKey = () => dayKey(new Date());

/** Calendar arithmetic on YYYY-MM-DD keys (zone-free). */
function addDaysKey(key, n) {
  const [y, m, d] = key.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}
const weekdayOfKey = (key) => {
  const [y, m, d] = key.split("-").map(Number);
  return (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
};
const daysBetweenKeys = (a, b) => {
  const u = (k) => { const [y, m, d] = k.split("-").map(Number); return Date.UTC(y, m - 1, d); };
  return Math.round((u(b) - u(a)) / 86400000);
};

/** The same day-of-month one month earlier, clamped (31 Mar -> 28/29 Feb). */
function sameDayLastMonth(key) {
  const [y, m, d] = key.split("-").map(Number);
  const py = m === 1 ? y - 1 : y;
  const pm = m === 1 ? 12 : m - 1;
  const last = new Date(Date.UTC(py, pm, 0)).getUTCDate();
  return `${py}-${pad(pm)}-${pad(Math.min(d, last))}`;
}

module.exports = {
  SHEET_TZ, DEFAULT_VIEWER_TZ, validZone, inZone, currentZone, partsOf, zonedDate,
  dayKey, hourOf, weekdayOf, todayKey, addDaysKey, weekdayOfKey, daysBetweenKeys, sameDayLastMonth,
};
