// Alerts: worked out from the data on every request, nothing to configure.
//   Sync      – the sheet cannot be read, or no booking arrives any more
//   Bookings  – busy or slow day, cancellations
//   Operations – pick-ups soon, today and tomorrow, busy days ahead
//   Fleet     – not enough available cars for tomorrow's pick-ups, maintenance
//   Data      – bookings without a price, a pick-up place or date; duplicates
const { isConfirmed, parseDate } = require("./sheets");
const { dayKey, todayKey, addDaysKey, partsOf, weekdayOfKey } = require("./time");
const { detail, PICKUP_LOC } = require("./locations");
const { priceOf } = require("./analytics");
const { moments } = require("./calendar");

const H = 3600e3;
const norm = (v) => String(v || "").toUpperCase().trim();
const isCancelled = (s) => /CANCEL/.test(norm(s));
const GROUP_RE = /car.*(group|class|category)|vehicle.*(group|class|category)|category/i;
const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const plural = (n, one, many = `${one}s`) => `${n.toLocaleString("en")} ${n === 1 ? one : many}`;
const LEVEL = { critical: 0, warning: 1, good: 2, info: 3 };

function item(r, when, extra = "") {
  const p = when ? partsOf(when) : null;
  const loc = detail(r, PICKUP_LOC);
  return {
    reservationNumber: r.reservationNumber, brand: r.brand,
    time: p ? `${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")}` : null,
    text: [loc, detail(r, GROUP_RE), extra].filter(Boolean).join(" · "),
  };
}

function buildAlerts({ reservations = [], sync = {}, cars = [], now = new Date() }) {
  const out = [];
  const add = (a) => out.push({ at: now.toISOString(), items: [], ...a });
  const today = todayKey();
  const tomorrow = addDaysKey(today, 1);
  const weekday = WEEKDAYS[weekdayOfKey(today)];
  const confirmed = reservations.filter((r) => isConfirmed(r.status));

  // ── Sync ──────────────────────────────────────────────
  const lastOk = sync.lastSuccessAt ? new Date(sync.lastSuccessAt) : null;
  if (sync.lastError && (!lastOk || new Date(sync.lastError.at) > lastOk)) {
    add({ id: "sync-error", level: "critical", category: "Sync", title: "The Google Sheet cannot be read", detail: `The dashboard shows the data from ${lastOk ? lastOk.toLocaleString("en-GB") : "before the error"}. Error: ${sync.lastError.message}` });
  } else if (lastOk && now - lastOk > Math.max(5 * 60e3, 3 * (sync.pollMs || 30e3))) {
    add({ id: "sync-stale", level: "warning", category: "Sync", title: "The data is not up to date", detail: `The sheet was last read ${Math.round((now - lastOk) / 60e3)} minutes ago.` });
  }

  const received = reservations.filter((r) => r.receivedAtDate && r.receivedAtDate <= now).sort((a, b) => b.receivedAtDate - a.receivedAtDate);
  const latest = received[0]?.receivedAtDate;
  // bookings received between two moments, the same hours 1–4 weeks ago
  const countBetween = (a, b) => received.reduce((n, r) => n + (r.receivedAtDate > a && r.receivedAtDate <= b ? 1 : 0), 0);
  const usual = (fromMs, toMs, filter = () => true) => {
    let total = 0;
    for (let w = 1; w <= 4; w++) {
      const a = new Date(fromMs - w * 7 * 24 * H);
      const b = new Date(toMs - w * 7 * 24 * H);
      total += received.reduce((n, r) => n + (r.receivedAtDate > a && r.receivedAtDate <= b && filter(r) ? 1 : 0), 0);
    }
    return total / 4;
  };

  if (latest && now - latest > 24 * H && countBetween(new Date(now - 8 * 24 * H), now) > 0) {
    const hours = Math.round((now - latest) / H);
    add({ id: `quiet-day-${dayKey(latest)}`, level: "critical", category: "Sync", title: `No new booking for ${hours >= 48 ? `${Math.round(hours / 24)} days` : `${hours} hours`}`, detail: "Bookings usually arrive every day. Check that n8n and the booking mailbox are running." });
  } else if (latest) {
    const expected = usual(now - 4 * H, now.getTime());
    if (countBetween(new Date(now - 4 * H), now) === 0 && expected >= 3) {
      add({ id: `quiet-${today}-${partsOf(now).hour}`, level: "warning", category: "Sync", title: "No new booking for 4 hours", detail: `Usually about ${Math.round(expected)} arrive in these hours on a ${weekday}. Check that n8n and the booking mailbox are running.` });
    }
  }

  // ── Bookings: today against the same weekday, same time ──
  const dayStart = (() => { const p = partsOf(now); return now.getTime() - ((p.hour * 60 + p.minute) * 60 + p.second) * 1000; })();
  const todayConfirmed = received.filter((r) => dayKey(r.receivedAtDate) === today && isConfirmed(r.status)).length;
  const usualSoFar = usual(dayStart, now.getTime(), (r) => isConfirmed(r.status));
  const hourNow = partsOf(now).hour;
  if (usualSoFar >= 4 && todayConfirmed >= usualSoFar * 1.5 && todayConfirmed >= usualSoFar + 5) {
    add({ id: `busy-${today}`, level: "good", category: "Bookings", title: `Busy day: ${plural(todayConfirmed, "booking")} so far`, detail: `About ${Math.round(usualSoFar)} by this time on a usual ${weekday} (${Math.round((todayConfirmed / usualSoFar - 1) * 100)}% more).`, page: "Analytics" });
  } else if (usualSoFar >= 6 && hourNow >= 12 && todayConfirmed <= usualSoFar * 0.5) {
    add({ id: `slow-${today}`, level: "warning", category: "Bookings", title: `Slow day: ${plural(todayConfirmed, "booking")} so far`, detail: `About ${Math.round(usualSoFar)} by this time on a usual ${weekday}.`, page: "Analytics" });
  }

  const cancelledToday = received.filter((r) => dayKey(r.receivedAtDate) === today && isCancelled(r.status));
  if (cancelledToday.length) {
    const daily = countBetween(new Date(now - 29 * 24 * H), new Date(dayStart)) ? received.filter((r) => isCancelled(r.status) && r.receivedAtDate > new Date(now - 29 * 24 * H) && r.receivedAtDate <= new Date(dayStart)).length / 28 : 0;
    const many = cancelledToday.length >= Math.max(3, daily * 2);
    add({
      id: `cancel-${today}-${cancelledToday.length}`, level: many ? "warning" : "info", category: "Bookings",
      title: `${plural(cancelledToday.length, "cancellation")} today`,
      detail: many ? `More than usual (about ${Math.max(1, Math.round(daily))} a day over the last 4 weeks).` : "Bookings cancelled by the client or the broker.",
      items: cancelledToday.slice(0, 30).map((r) => item(r, moments(r).pickup, "pick-up " + (detail(r, /pick.?up.*date/i) || "?"))), page: "Reservations",
    });
  }

  // ── Operations ─────────────────────────────────────────
  const pickSoon = confirmed.filter((r) => { const p = moments(r).pickup; return p && p > now && p - now <= 3 * H; }).sort((a, b) => moments(a).pickup - moments(b).pickup);
  if (pickSoon.length) {
    add({ id: `soon-${today}-${hourNow}`, level: "info", category: "Operations", title: `${plural(pickSoon.length, "pick-up")} in the next 3 hours`, detail: "Cars to have ready.", items: pickSoon.slice(0, 30).map((r) => item(r, moments(r).pickup)), page: "Calendar" });
  }
  const opsOf = (key) => ({
    pickups: confirmed.filter((r) => moments(r).pickupKey === key),
    returns: confirmed.filter((r) => moments(r).dropoffKey === key),
  });
  const t0 = opsOf(today);
  if (t0.pickups.length || t0.returns.length) {
    add({ id: `today-${today}`, level: "info", category: "Operations", title: `Today: ${plural(t0.pickups.length, "pick-up")}, ${plural(t0.returns.length, "return")}`, detail: "From the pick-up and drop-off dates of confirmed bookings.", page: "Calendar" });
  }
  const t1 = opsOf(tomorrow);
  if (t1.pickups.length || t1.returns.length) {
    add({ id: `tomorrow-${tomorrow}`, level: "info", category: "Operations", title: `Tomorrow: ${plural(t1.pickups.length, "pick-up")}, ${plural(t1.returns.length, "return")}`, detail: "Plan the cars and the staff.", page: "Calendar" });
  }
  // busiest day of the coming week, when well above the usual
  const ahead = Array.from({ length: 7 }, (_, i) => addDaysKey(today, i + 1)).map((k) => ({ k, n: confirmed.filter((r) => moments(r).pickupKey === k).length }));
  const avgAhead = ahead.reduce((s, x) => s + x.n, 0) / 7;
  const peak = ahead.reduce((b, x) => (x.n > b.n ? x : b), { n: 0 });
  if (peak.n >= 10 && peak.n >= avgAhead * 1.5) {
    add({ id: `peak-${peak.k}`, level: "info", category: "Operations", title: `Busy day ahead: ${plural(peak.n, "pick-up")} on ${WEEKDAYS[weekdayOfKey(peak.k)]} ${peak.k.slice(8)}/${peak.k.slice(5, 7)}`, detail: `About ${Math.round(avgAhead)} a day the rest of the week.`, page: "Calendar" });
  }

  // ── Fleet ──────────────────────────────────────────────
  if (cars.length) {
    const groups = new Map();
    cars.forEach((c) => {
      const k = norm(c.group);
      if (!k) return;
      const g = groups.get(k) || { name: c.group, total: 0, available: 0 };
      g.total++; if (c.status === "Available") g.available++;
      groups.set(k, g);
    });
    const need = new Map();
    t1.pickups.forEach((r) => { const k = norm(detail(r, GROUP_RE)); if (groups.has(k)) need.set(k, (need.get(k) || 0) + 1); });
    const short = [...need.entries()].filter(([k, n]) => n > groups.get(k).available).map(([k, n]) => ({ ...groups.get(k), need: n }));
    if (short.length) {
      add({
        id: `short-${tomorrow}-${short.map((s) => s.name + s.need + s.available).join("|")}`, level: "warning", category: "Fleet",
        title: `Not enough available cars for tomorrow (${short.length === 1 ? short[0].name : plural(short.length, "car group")})`,
        detail: "Pick-ups tomorrow against cars marked Available today. Returns can free more cars.",
        items: short.map((s) => ({ text: `${s.name}: ${plural(s.need, "pick-up")} tomorrow, ${s.available} available of ${s.total}` })), page: "Fleet",
      });
    }
    const maint = cars.filter((c) => c.status === "Maintenance");
    if (maint.length) {
      add({ id: `maint-${today}-${maint.length}`, level: "info", category: "Fleet", title: `${plural(maint.length, "car")} in maintenance`, detail: `${Math.round((maint.length / cars.length) * 100)}% of the fleet.`, items: maint.slice(0, 30).map((c) => ({ reservationNumber: c.plate, brand: c.brand, text: [c.model, c.group, c.station].filter(Boolean).join(" · ") })), page: "Fleet" });
    }
  }

  // ── Data quality (confirmed bookings received in the last 30 days) ──
  const recent = confirmed.filter((r) => r.receivedAtDate && now - r.receivedAtDate <= 30 * 24 * H);
  const noPrice = recent.filter((r) => !priceOf(r));
  if (noPrice.length) {
    add({ id: `noprice-${today}-${noPrice.length}`, level: noPrice.length > recent.length * 0.1 ? "warning" : "info", category: "Data", title: `${plural(noPrice.length, "recent booking")} without a price`, detail: "Revenue is lower than real for these. Admins can fill prices in Admin → Revenue.", items: noPrice.slice(0, 30).map((r) => item(r, r.receivedAtDate, "received")) });
  }
  const noPickup = recent.filter((r) => !moments(r).pickup || !detail(r, PICKUP_LOC));
  if (noPickup.length) {
    add({ id: `nopickup-${today}-${noPickup.length}`, level: "warning", category: "Data", title: `${plural(noPickup.length, "recent booking")} without a pick-up place or date`, detail: "They are missing from the calendar and the locations map. The e-mail may not have been read correctly by n8n.", items: noPickup.slice(0, 30).map((r) => item(r, r.receivedAtDate, "received")) });
  }
  const backwards = recent.filter((r) => { const m = moments(r); return m.pickup && m.dropoff && m.dropoff < m.pickup; });
  if (backwards.length) {
    add({ id: `backwards-${today}-${backwards.length}`, level: "warning", category: "Data", title: `${plural(backwards.length, "booking")} with the return before the pick-up`, detail: "Check the dates in the sheet.", items: backwards.slice(0, 30).map((r) => item(r, moments(r).pickup)) });
  }
  const seen = new Map();
  confirmed.filter((r) => r.receivedAtDate && now - r.receivedAtDate <= 90 * 24 * H).forEach((r) => {
    const k = norm(r.reservationNumber);
    if (k) seen.set(k, [...(seen.get(k) || []), r]);
  });
  const dups = [...seen.values()].filter((l) => l.length > 1);
  if (dups.length) {
    add({ id: `dups-${today}-${dups.length}`, level: "info", category: "Data", title: `${plural(dups.length, "reservation number")} confirmed more than once`, detail: "The same booking may be counted twice (a modified booking sent again?). Admins can hide the extra row in Admin → Reservations.", items: dups.slice(0, 30).map((l) => ({ reservationNumber: l[0].reservationNumber, brand: l[0].brand, text: `${l.length} rows: ${l.map((r) => r.sheetRow).join(", ")}` })) });
  }

  return out.sort((a, b) => LEVEL[a.level] - LEVEL[b.level]);
}

module.exports = { buildAlerts };
