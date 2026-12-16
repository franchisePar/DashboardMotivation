// Calendar: pick-ups and returns per day (from the reservations' pick-up
// and drop-off dates), in the viewer's time zone.
const { parseDate, isConfirmed } = require("./sheets");
const { dayKey, todayKey, addDaysKey, weekdayOfKey, partsOf } = require("./time");
const { detail, pickupOf, PICKUP_DATE, DROPOFF_DATE, PICKUP_LOC, DROPOFF_LOC } = require("./locations");
const { rentalDays } = require("./analytics");

const norm = (v) => String(v || "").toUpperCase().trim();
const isCancelled = (s) => /CANCEL/.test(norm(s));
const GROUP_RE = /car.*(group|class|category)|vehicle.*(group|class|category)|category/i;

// pick-up / drop-off moments, cached per reservation object
const momentCache = new WeakMap();
function moments(r) {
  if (momentCache.has(r)) return momentCache.get(r);
  const p = parseDate(detail(r, PICKUP_DATE));
  const d = parseDate(detail(r, DROPOFF_DATE));
  const m = { pickup: p, dropoff: d, pickupKey: dayKey(p), dropoffKey: dayKey(d) };
  momentCache.set(r, m);
  return m;
}

const inScope = (params) => {
  const brand = norm(params.brand);
  const country = norm(params.country);
  return (r) => (!brand || brand === "ALL" || r.brand === brand) && (!country || country === "ALL" || norm(r.country) === country);
};

/** Month grid (Monday first, whole weeks) with pick-ups, returns and bookings received per day. */
function queryCalendar(reservations, params = {}) {
  const today = todayKey();
  const month = /^\d{4}-\d{2}$/.test(params.month || "") ? params.month : today.slice(0, 7);
  const first = `${month}-01`;
  const start = addDaysKey(first, -weekdayOfKey(first));
  const nextMonth = (() => { const [y, m] = month.split("-").map(Number); return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`; })();
  const lastDay = addDaysKey(nextMonth, -1);
  const end = addDaysKey(lastDay, 6 - weekdayOfKey(lastDay));

  const days = new Map();
  for (let k = start; k <= end; k = addDaysKey(k, 1)) {
    days.set(k, { date: k, inMonth: k.slice(0, 7) === month, pickups: 0, returns: 0, booked: 0, cancelled: 0, onRent: 0, brands: { UNITED: 0, MOVIS: 0, DRIVO: 0 } });
  }
  const scope = inScope(params);
  let undated = 0;
  reservations.forEach((r) => {
    if (!scope(r)) return;
    const got = dayKey(r.receivedAtDate);
    if (got && days.has(got)) { if (isCancelled(r.status)) days.get(got).cancelled++; else if (isConfirmed(r.status)) days.get(got).booked++; }
    if (!isConfirmed(r.status)) return;
    const m = moments(r);
    if (!m.pickupKey) { undated++; return; }
    const p = days.get(m.pickupKey);
    if (p) { p.pickups++; if (p.brands[r.brand] !== undefined) p.brands[r.brand]++; }
    const d = m.dropoffKey && days.get(m.dropoffKey);
    if (d) d.returns++;
    // cars out on each day of the grid
    if (m.dropoffKey && m.dropoffKey > m.pickupKey && m.pickupKey <= end && m.dropoffKey >= start) {
      for (let k = m.pickupKey < start ? start : m.pickupKey; k <= end && k < m.dropoffKey; k = addDaysKey(k, 1)) days.get(k).onRent++;
    }
  });
  const list = [...days.values()];
  const inMonth = list.filter((d) => d.inMonth);
  const sum = (f) => inMonth.reduce((s, d) => s + d[f], 0);
  return {
    month, today, start, end,
    days: list,
    totals: { pickups: sum("pickups"), returns: sum("returns"), booked: sum("booked"), cancelled: sum("cancelled") },
    max: { pickups: Math.max(1, ...list.map((d) => d.pickups)), returns: Math.max(1, ...list.map((d) => d.returns)), onRent: Math.max(1, ...list.map((d) => d.onRent)) },
    busiest: inMonth.reduce((b, d) => (d.pickups > (b?.pickups || 0) ? d : b), null),
    undated,
  };
}

function row(r, when) {
  const p = when ? partsOf(when) : null;
  const loc = pickupOf(r);
  return {
    id: r.id, reservationNumber: r.reservationNumber, brand: r.brand, status: r.status, country: r.country,
    time: p ? `${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")}` : null,
    pickupLocation: detail(r, PICKUP_LOC) || null, dropoffLocation: detail(r, DROPOFF_LOC) || null,
    locationName: loc?.name || null, locationCode: loc && !loc.approximate ? loc.code : null,
    pickupDate: detail(r, PICKUP_DATE) || null, dropoffDate: detail(r, DROPOFF_DATE) || null,
    carGroup: detail(r, GROUP_RE) || null, days: rentalDays(r), broker: detail(r, /broker|source|channel/i) || null,
  };
}

/** Pick-ups and returns of one day, by time. */
function queryCalendarDay(reservations, params = {}) {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(params.date || "") ? params.date : todayKey();
  const scope = inScope(params);
  const pickups = [];
  const returns = [];
  const cancelled = [];
  reservations.forEach((r) => {
    if (!scope(r)) return;
    const m = moments(r);
    if (isCancelled(r.status)) { if (m.pickupKey === date) cancelled.push(row(r, m.pickup)); return; }
    if (!isConfirmed(r.status)) return;
    if (m.pickupKey === date) pickups.push(row(r, m.pickup));
    if (m.dropoffKey === date) returns.push(row(r, m.dropoff));
  });
  const byTime = (a, b) => String(a.time).localeCompare(String(b.time));
  return { date, today: todayKey(), pickups: pickups.sort(byTime), returns: returns.sort(byTime), cancelled: cancelled.sort(byTime) };
}

module.exports = { queryCalendar, queryCalendarDay, moments };
