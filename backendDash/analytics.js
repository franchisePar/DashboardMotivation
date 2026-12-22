// Analytics: every statistic is computed from the sheet rows — nothing is
// estimated or invented. A period (from/to, inclusive YYYY-MM-DD on the
// booking date) is compared with the period of equal length just before it.
const { parseDate, isConfirmed } = require("./sheets");
const { dayKey, todayKey, addDaysKey, weekdayOfKey, daysBetweenKeys, partsOf, inZone } = require("./time");
const { pickupOf, detail, PICKUP_DATE, DROPOFF_DATE } = require("./locations");

const BRANDS = ["UNITED", "MOVIS", "DRIVO"];
const norm = (v) => String(v || "").toUpperCase().trim();
const isCancelled = (s) => ["CANCELED", "CANCELLED"].includes(norm(s));

// ── Price: "€ 1.234,50", "245.50 EUR", "USD 300", "$1,234.56" ──────────
const SYMBOLS = { "€": "EUR", $: "USD", "£": "GBP", "₺": "TRY", "MAD": "MAD", DH: "MAD", DHS: "MAD" };
function parsePrice(raw) {
  if (raw == null) return null;
  const str = String(raw).trim();
  if (!str) return null;
  let currency = null;
  const code = str.match(/\b([A-Z]{3})\b/i);
  if (code && !/^\d/.test(code[1])) currency = code[1].toUpperCase();
  if (!currency) {
    for (const [sym, cur] of Object.entries(SYMBOLS)) {
      if (str.toUpperCase().includes(sym)) { currency = cur; break; }
    }
  }
  const numMatch = str.replace(/\s/g, "").match(/-?\d[\d.,']*/);
  if (!numMatch) return null;
  let n = numMatch[0].replace(/'/g, "");
  const lastComma = n.lastIndexOf(","), lastDot = n.lastIndexOf(".");
  if (lastComma > -1 && lastDot > -1) {
    // the later separator is the decimal one
    n = lastComma > lastDot ? n.replace(/\./g, "").replace(",", ".") : n.replace(/,/g, "");
  } else if (lastComma > -1) {
    // "245,50" → decimal; "1,234" → thousands
    n = /,\d{1,2}$/.test(n) ? n.replace(",", ".") : n.replace(/,/g, "");
  } else if ((n.match(/\./g) || []).length > 1) {
    n = n.replace(/\./g, "");
  }
  const amount = parseFloat(n);
  if (!isFinite(amount) || amount <= 0 || amount > 1e7) return null;
  return { amount, currency: currency || "EUR" };
}

const PRICE_RE = /total.*price|price|amount|total/i;
// The booking's total: the "Total Price" column first. Other money columns
// (extras, tax, prepaid, time & mileage, deposit) are never the total.
const TOTAL_RE = /^\s*total\s*price\s*$/i;
const NOT_TOTAL_RE = /extra|tax|prepaid|pre-paid|mileage|time\s*&|deposit|excess|cdw|insurance|fee|driver/i;
const priceOf = (r) => {
  const exact = detail(r, TOTAL_RE);
  if (exact != null) return parsePrice(exact);
  const d = r.details || {};
  for (const k of Object.keys(d)) if (PRICE_RE.test(k) && !NOT_TOTAL_RE.test(k)) return parsePrice(d[k]);
  return null;
};

// The currency most bookings are priced in, over the whole sheet (stable
// from one period to the next, also for old months without prices)
const currencyCache = new WeakMap();
function mainCurrencyOf(reservations) {
  if (currencyCache.has(reservations)) return currencyCache.get(reservations);
  const n = {};
  reservations.forEach((r) => { const p = isConfirmed(r.status) && priceOf(r); if (p) n[p.currency] = (n[p.currency] || 0) + 1; });
  const cur = Object.entries(n).sort((a, b) => b[1] - a[1])[0]?.[0] || "EUR";
  currencyCache.set(reservations, cur);
  return cur;
}

// Revenue per month and brand from the booking prices: { "YYYY-MM|BRAND": amount }
function revenueByMonthBrand(reservations, currency) {
  const m = new Map();
  reservations.forEach((r) => {
    if (!isConfirmed(r.status)) return;
    const k = dayKey(r.receivedAtDate);
    const p = k && priceOf(r);
    if (!p || p.currency !== currency) return;
    const key = `${k.slice(0, 7)}|${r.brand}`;
    m.set(key, (m.get(key) || 0) + p.amount);
  });
  return m;
}

const daysInMonth = (month) => new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 0)).getUTCDate();

/**
 * Revenue corrections made in Admin → Revenue, per month and brand:
 *   "set" — the real revenue of that month (replaces the booking prices' total)
 *   "add" — extra revenue on top of the booking prices
 * Returns { months: Map("YYYY-MM|BRAND" -> { calc, set, add, delta }), perDay(key, brand) }
 * The difference is spread evenly over the days of the month, so any period
 * (a week, 30 days, a year) gets its share.
 */
function revenueCorrections(reservations, adjustments = [], currency) {
  const calc = revenueByMonthBrand(reservations, currency);
  const months = new Map();
  [...adjustments]
    .filter((a) => !a.removedAt && a.currency === currency && /^\d{4}-\d{2}$/.test(a.month) && BRANDS.includes(a.brand) && isFinite(parseFloat(a.amount)))
    .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)))
    .forEach((a) => {
      const key = `${a.month}|${a.brand}`;
      const e = months.get(key) || { calc: calc.get(key) || 0, set: null, add: 0, entries: 0 };
      if (a.mode === "set") e.set = parseFloat(a.amount); // the latest one counts
      else e.add += parseFloat(a.amount);
      e.entries++;
      months.set(key, e);
    });
  months.forEach((e) => { e.delta = e.set != null ? e.set - e.calc : e.add; });
  // the current month is spread over the days so far, so its whole
  // correction counts today already
  const today = todayKey();
  const perDay = (key, brand) => {
    const month = key.slice(0, 7);
    const e = months.get(`${month}|${brand}`);
    if (!e) return 0;
    if (month === today.slice(0, 7)) return key > today ? 0 : e.delta / Number(today.slice(8, 10));
    return e.delta / daysInMonth(month);
  };
  return { months, perDay, calc };
}

function rentalDays(r) {
  const raw = detail(r, /rental.*day|days|duration/i);
  const n = raw != null ? parseFloat(String(raw).replace(",", ".")) : NaN;
  if (isFinite(n) && n > 0 && n < 400) return n;
  const p = parseDate(detail(r, PICKUP_DATE));
  const d = parseDate(detail(r, DROPOFF_DATE));
  if (p && d && d > p) return Math.max(1, Math.ceil((d - p) / 86400000));
  return null;
}

// days between the booking and the pick-up
function leadDays(r) {
  const p = parseDate(detail(r, PICKUP_DATE));
  if (!p || !r.receivedAtDate) return null;
  const days = (p - r.receivedAtDate) / 86400000;
  return days >= -1 && days < 730 ? Math.max(0, days) : null;
}

const addDays = addDaysKey;
const daysBetween = daysBetweenKeys;

function bucketKey(key, granularity) {
  if (granularity === "day") return key;
  if (granularity === "month") return key.slice(0, 7);
  // ISO-ish week starting Monday → key of that Monday
  return addDaysKey(key, -weekdayOfKey(key));
}

function pct(cur, prev) {
  if (!prev) return cur ? null : 0;
  return Math.round(((cur - prev) / prev) * 1000) / 10;
}

function summarize(rows) {
  const confirmed = rows.filter((r) => isConfirmed(r.status));
  const cancelled = rows.filter((r) => isCancelled(r.status));
  const revenueByCurrency = {};
  const days = [];
  const leads = [];
  confirmed.forEach((r) => {
    const p = parsePrice(detail(r, /total.*price|price|amount|total/i));
    if (p) {
      const c = (revenueByCurrency[p.currency] ||= { amount: 0, count: 0 });
      c.amount += p.amount;
      c.count++;
    }
    const d = rentalDays(r);
    if (d) days.push(d);
    const l = leadDays(r);
    if (l != null) leads.push(l);
  });
  const avg = (a) => (a.length ? Math.round((a.reduce((s, v) => s + v, 0) / a.length) * 10) / 10 : null);
  return {
    total: rows.length,
    confirmed: confirmed.length,
    cancelled: cancelled.length,
    cancellationRate: rows.length ? Math.round((cancelled.length / rows.length) * 1000) / 10 : 0,
    revenueByCurrency,
    avgRentalDays: avg(days),
    rentalDaysSample: days.length,
    avgLeadDays: avg(leads),
    leadSample: leads.length,
  };
}

function queryAnalytics(reservations, params = {}, adjustments = []) {
  const brand = norm(params.brand);
  const today = todayKey();

  const inBrand = reservations.filter((r) => !brand || brand === "ALL" || r.brand === brand);
  const dated = inBrand.filter((r) => dayKey(r.receivedAtDate));
  const firstKey = dated.reduce((m, r) => { const k = dayKey(r.receivedAtDate); return !m || k < m ? k : m; }, null) || today;

  let to = /^\d{4}-\d{2}-\d{2}$/.test(params.to || "") ? params.to : today;
  let from = /^\d{4}-\d{2}-\d{2}$/.test(params.from || "") ? params.from : addDays(to, -29);
  if (params.range === "all") from = firstKey;
  if (from > to) [from, to] = [to, from];
  const span = daysBetween(from, to) + 1;
  const prevTo = addDays(from, -1);
  const prevFrom = addDays(prevTo, -(span - 1));

  const inRange = (r, a, b) => { const k = dayKey(r.receivedAtDate); return k && k >= a && k <= b; };
  const rows = dated.filter((r) => inRange(r, from, to));
  const prevRows = dated.filter((r) => inRange(r, prevFrom, prevTo));

  const cur = summarize(rows);
  const prev = summarize(prevRows);
  const mainCurrency = mainCurrencyOf(reservations);
  const currencies = Object.entries(cur.revenueByCurrency).sort((a, b) => (b[0] === mainCurrency) - (a[0] === mainCurrency) || b[1].count - a[1].count);

  // corrections from Admin → Revenue for the brands shown
  const corr = revenueCorrections(reservations, adjustments, mainCurrency);
  const brandsIn = !brand || brand === "ALL" ? BRANDS : [brand];
  const corrBetween = (a, b, only = brandsIn) => {
    if (!corr.months.size) return 0;
    let sum = 0;
    for (let k = a; k <= b; k = addDays(k, 1)) only.forEach((x) => { sum += corr.perDay(k, x); });
    return sum;
  };
  const correction = corrBetween(from, to);
  const prevCorrection = corrBetween(prevFrom, prevTo);
  const revenue = (cur.revenueByCurrency[mainCurrency]?.amount || 0) + correction;
  const prevRevenue = (prev.revenueByCurrency[mainCurrency]?.amount || 0) + prevCorrection;
  const bookingRevenue = cur.revenueByCurrency[mainCurrency]?.amount || 0;
  const prevBookingRevenue = prev.revenueByCurrency[mainCurrency]?.amount || 0;
  const pricedCount = cur.revenueByCurrency[mainCurrency]?.count || 0;

  // ── Trend ──
  const granularity = ["day", "week", "month"].includes(params.granularity)
    ? params.granularity
    : span <= 45 ? "day" : span <= 200 ? "week" : "month";
  const buckets = new Map();
  for (let k = from; k <= to; k = addDays(k, 1)) {
    const b = bucketKey(k, granularity);
    if (!buckets.has(b)) buckets.set(b, { key: b, UNITED: 0, MOVIS: 0, DRIVO: 0, total: 0, cancelled: 0, revenue: 0 });
  }
  const confirmedRows = rows.filter((r) => isConfirmed(r.status));
  rows.forEach((r) => {
    const b = buckets.get(bucketKey(dayKey(r.receivedAtDate), granularity));
    if (!b) return;
    if (isCancelled(r.status)) { b.cancelled++; return; }
    if (!isConfirmed(r.status)) return;
    b.total++;
    if (b[r.brand] !== undefined) b[r.brand]++;
    const p = parsePrice(detail(r, /total.*price|price|amount|total/i));
    if (p && p.currency === mainCurrency) b.revenue += p.amount;
  });
  if (corr.months.size) {
    for (let k = from; k <= to; k = addDays(k, 1)) {
      const b = buckets.get(bucketKey(k, granularity));
      if (b) brandsIn.forEach((x) => { b.revenue += corr.perDay(k, x); });
    }
  }
  const trend = [...buckets.values()].map((b) => ({ ...b, revenue: Math.round(b.revenue) }));

  // ── Breakdowns (confirmed bookings) ──
  const countBy = (list, keyFn) => {
    const m = new Map();
    list.forEach((r) => {
      const k = keyFn(r);
      if (!k) return;
      const e = m.get(k.key) || { ...k, count: 0, revenue: 0, UNITED: 0, MOVIS: 0, DRIVO: 0 };
      e.count++;
      if (e[r.brand] !== undefined) e[r.brand]++;
      const p = parsePrice(detail(r, /total.*price|price|amount|total/i));
      if (p && p.currency === mainCurrency) e.revenue += p.amount;
      m.set(k.key, e);
    });
    return [...m.values()].map((e) => ({ ...e, revenue: Math.round(e.revenue) })).sort((a, b) => b.count - a.count);
  };

  const byBrand = BRANDS.map((b) => {
    const list = confirmedRows.filter((r) => r.brand === b);
    const prevList = prevRows.filter((r) => r.brand === b && isConfirmed(r.status));
    const rev = (l) => l.reduce((s, r) => {
      const p = parsePrice(detail(r, /total.*price|price|amount|total/i));
      return p && p.currency === mainCurrency ? s + p.amount : s;
    }, 0);
    const revenueNow = rev(list) + corrBetween(from, to, [b]);
    const revenuePrev = rev(prevList) + corrBetween(prevFrom, prevTo, [b]);
    return {
      brand: b,
      count: list.length,
      change: pct(list.length, prevList.length),
      revenue: Math.round(revenueNow),
      revenueChange: pct(revenueNow, revenuePrev),
      spark: trend.map((t) => t[b]),
    };
  });

  const statusMap = {};
  rows.forEach((r) => {
    const s = norm(r.status) || "UNKNOWN";
    const k = s === "CANCELLED" ? "CANCELED" : s;
    statusMap[k] = (statusMap[k] || 0) + 1;
  });
  const byStatus = Object.entries(statusMap).map(([status, count]) => ({ status, count })).sort((a, b) => b.count - a.count);

  const topLocations = countBy(confirmedRows, (r) => {
    const l = pickupOf(r);
    return l ? { key: l.key, code: l.approximate ? null : l.code, name: l.name, countryCode: l.countryCode } : null;
  }).slice(0, 8);

  const topCountries = countBy(confirmedRows, (r) => (r.country ? { key: norm(r.country), country: r.country } : null));

  const carGroups = countBy(confirmedRows, (r) => {
    const g = detail(r, /car.*(group|class|category)|vehicle.*(group|class|category)|category/i);
    return g ? { key: norm(g), name: String(g).trim() } : null;
  });

  const brokers = countBy(confirmedRows, (r) => {
    const b = detail(r, /broker|source|channel/i);
    return b ? { key: norm(b), name: String(b).trim() } : null;
  });

  // ── Heatmap: weekday × hour of booking ──
  const heat = Array.from({ length: 7 }, () => Array(24).fill(0));
  confirmedRows.forEach((r) => {
    const p = partsOf(r.receivedAtDate);
    heat[p.weekday][p.hour]++;
  });

  // rental length distribution
  const lengthBands = [
    { label: "1–3 days", min: 1, max: 3 },
    { label: "4–7 days", min: 4, max: 7 },
    { label: "8–14 days", min: 8, max: 14 },
    { label: "15+ days", min: 15, max: Infinity },
  ].map((b) => ({ label: b.label, count: confirmedRows.filter((r) => { const d = rentalDays(r); return d && d >= b.min && d <= b.max; }).length }));

  return {
    range: { from, to, days: span, prevFrom, prevTo, granularity, firstDataDay: firstKey },
    currency: mainCurrency,
    otherCurrencies: currencies.filter(([c]) => c !== mainCurrency).map(([c, v]) => ({ currency: c, amount: Math.round(v.amount), count: v.count })),
    kpis: {
      reservations: { value: cur.confirmed, change: pct(cur.confirmed, prev.confirmed), prev: prev.confirmed },
      revenue: { value: Math.round(revenue), change: pct(revenue, prevRevenue), prev: Math.round(prevRevenue), priced: pricedCount, fromBookings: Math.round(bookingRevenue), corrected: Math.round(correction) },
      // the average stays on the bookings that have a price
      avgBookingValue: { value: pricedCount ? Math.round(bookingRevenue / pricedCount) : null, change: pct(pricedCount ? bookingRevenue / pricedCount : 0, prev.revenueByCurrency[mainCurrency]?.count ? prevBookingRevenue / prev.revenueByCurrency[mainCurrency].count : 0) },
      avgRentalDays: { value: cur.avgRentalDays, change: cur.avgRentalDays && prev.avgRentalDays ? pct(cur.avgRentalDays, prev.avgRentalDays) : null, sample: cur.rentalDaysSample },
      cancellationRate: { value: cur.cancellationRate, change: Math.round((cur.cancellationRate - prev.cancellationRate) * 10) / 10, cancelled: cur.cancelled, total: cur.total },
      avgLeadDays: { value: cur.avgLeadDays, change: cur.avgLeadDays && prev.avgLeadDays ? pct(cur.avgLeadDays, prev.avgLeadDays) : null, sample: cur.leadSample },
    },
    trend,
    byBrand,
    byStatus,
    topLocations,
    topCountries,
    carGroups,
    brokers,
    heatmap: heat,
    lengthBands,
  };
}

module.exports = { queryAnalytics, parsePrice, priceOf, rentalDays, mainCurrencyOf, revenueCorrections, PRICE_RE, BRANDS };
