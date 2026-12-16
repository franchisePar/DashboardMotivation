const { google } = require("googleapis");
const { resolveLocation, pickupOf, detail, PICKUP_DATE, DROPOFF_LOC, DROPOFF_DATE } = require("./locations");
require("dotenv").config();

// Read + write: the admin side writes the Users / History / Usage tabs and
// reservation edits. Reading works even if the sheet is shared as Viewer only.
const SCOPES = ["https://www.googleapis.com/auth/spreadsheets"];

const COLUMN_MAP = {
  RESERVATION_NUMBER: 0,
  BRAND: 1,
  STATUS: 2,
  COUNTRY: 3,
  RECEIVED_AT: 4
};
const CORE_COLUMN_COUNT = 5;

function getAuthClient() {
  const privateKey = process.env.GOOGLE_PRIVATE_KEY
    ? process.env.GOOGLE_PRIVATE_KEY.replace(/\\n/g, "\n")
    : "";

  return new google.auth.JWT(
    process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL,
    null,
    privateKey,
    SCOPES
  );
}

const { dayKey, todayKey, addDaysKey, hourOf, sameDayLastMonth, zonedDate } = require("./time");

function normalizeBrand(raw) {
  const brand = (raw || "").toUpperCase().trim();
  if (brand.includes("UNITED")) return "UNITED";
  if (brand === "MOVIS") return "MOVIS";
  if (brand === "DRIVO") return "DRIVO";
  return brand;
}

function isConfirmed(status) {
  return (status || "").toUpperCase().trim() === "CONFIRMED";
}

// Sheet timestamps have no zone: read them as SHEET_TIMEZONE (see time.js).
function parseDate(raw) {
  if (!raw) return null;
  if (raw instanceof Date) return isNaN(raw.getTime()) ? null : raw;

  const str = String(raw).trim();

  // ISO with an explicit zone ("Z" or "+01:00"): already an instant
  if (/^\d{4}-\d{2}-\d{2}T[\d:.]+(Z|[+-]\d{2}:?\d{2})$/i.test(str)) {
    const d = new Date(str);
    if (!isNaN(d.getTime())) return d;
  }

  // YYYY-MM-DD[ HH:MM[:SS]]
  let m = str.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?)?$/);
  if (m) {
    const [, y, mo, d, h = 0, mi = 0, se = 0] = m;
    return zonedDate(+y, +mo, +d, +h, +mi, +se);
  }

  // DD/MM/YYYY[ HH:MM[:SS]] (also with - or .)
  m = str.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
  if (m) {
    const [, d, mo, y, h = 0, mi = 0, se = 0] = m;
    return zonedDate(+y, +mo, +d, +h, +mi, +se);
  }

  // Google Sheets / Excel serial number
  if (/^\d+\.?\d*$/.test(str) && str.length < 20) {
    const serial = parseFloat(str);
    if (serial > 30000 && serial < 60000) {
      const t = new Date(Date.UTC(1899, 11, 30) + Math.round(serial * 86400000));
      return zonedDate(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate(), t.getUTCHours(), t.getUTCMinutes(), t.getUTCSeconds());
    }
  }

  // anything else the JS parser understands (read as an instant)
  const d = new Date(str);
  return isNaN(d.getTime()) ? null : d;
}

// "today", "yesterday", "this month": in the viewer's time zone (time.js)
function isToday(date) {
  const key = dayKey(date);
  return key !== null && key === todayKey();
}

function isYesterday(date) {
  const key = dayKey(date);
  return key !== null && key === addDaysKey(todayKey(), -1);
}

function isThisMonth(date) {
  const key = dayKey(date);
  return key !== null && key.slice(0, 7) === todayKey().slice(0, 7);
}

async function fetchSheetData() {
  try {
    const sheets = getSheetsApi();

    const response = await sheets.spreadsheets.values.get({
      spreadsheetId: process.env.GOOGLE_SHEET_ID,
      // Row 1 = headers. Columns A–E are the core fields (fixed positions);
      // any extra columns n8n writes (F onwards) are read by their header
      // name and exposed as reservation details.
      // Whole columns ("A:Z"), not a fixed row count: the sheet can grow
      // without limit and every row is read. SHEET_RANGE can override it
      // (e.g. "Feuille 1!A:Z") without a code change.
      range: process.env.SHEET_RANGE || "A:Z",
    });

    const [headerRow = [], ...rows] = response.data.values || [];
    const extraHeaders = headerRow
      .slice(CORE_COLUMN_COUNT)
      .map((h, i) => String(h || "").trim() || `Column ${String.fromCharCode(65 + CORE_COLUMN_COUNT + i)}`);
    console.log(`Fetched ${rows.length} rows from sheet (${extraHeaders.length} detail columns)`);

    return rows
      .map((row, i) => ({ row, sheetRow: i + 2 })) // sheet row number (row 1 = headers)
      .filter(({ row }) => row && row.length >= 3)
      .map(({ row, sheetRow }) => {
        let brand = (row[COLUMN_MAP.BRAND] || "").toUpperCase().trim();
        let status = (row[COLUMN_MAP.STATUS] || "").toUpperCase().trim();

        const isBrandActuallyStatus = ["CONFIRMED", "CANCELED", "CANCELLED"].includes(brand);
        const isStatusActuallyBrand = ["UNITED", "MOVIS", "DRIVO"].includes(status);
        if (isBrandActuallyStatus && isStatusActuallyBrand) {
          [brand, status] = [status, brand];
        }

        const receivedAt = parseDate(row[COLUMN_MAP.RECEIVED_AT]);

        const details = {};
        extraHeaders.forEach((header, i) => {
          const value = row[CORE_COLUMN_COUNT + i];
          if (value !== undefined && String(value).trim() !== "") details[header] = String(value).trim();
        });

        return {
          id: `row-${sheetRow}`,
          sheetRow,
          reservationNumber: row[COLUMN_MAP.RESERVATION_NUMBER] || "",
          status,
          brand: normalizeBrand(brand),
          country: row[COLUMN_MAP.COUNTRY] || "",
          receivedAtDate: receivedAt,
          details,
        };
      });
  } catch (error) {
    console.error("Error fetching data from Google Sheets:", error.message);
    throw error;
  }
}

function buildDashboardData(reservations) {
  const BRANDS = ["UNITED", "MOVIS", "DRIVO"];
  const now = new Date();
  const today = todayKey();
  const month = today.slice(0, 7);
  // same period last month: from the 1st up to the same day of the month
  const lastMonthSameDay = sameDayLastMonth(today);
  const lastMonth = lastMonthSameDay.slice(0, 7);

  const confirmed = reservations.filter((r) => isConfirmed(r.status));
  const keyOf = new Map(reservations.map((r) => [r, dayKey(r.receivedAtDate)]));
  const todayBookings = reservations.filter((r) => keyOf.get(r) === today);
  const todayConfirmed = todayBookings.filter((r) => isConfirmed(r.status));
  const yesterdayConfirmed = confirmed.filter((r) => isYesterday(r.receivedAtDate));

  const thisMonthConfirmed = confirmed.filter((r) => keyOf.get(r)?.slice(0, 7) === month);
  const lastMonthConfirmed = confirmed.filter((r) => keyOf.get(r)?.slice(0, 7) === lastMonth);
  const lastMonthToDate = lastMonthConfirmed.filter((r) => keyOf.get(r) <= lastMonthSameDay);

  const brandStats = {};
  BRANDS.forEach((brand) => {
    const allBrandConfirmed = confirmed.filter((r) => r.brand === brand);
    const todayBrandConfirmed = todayConfirmed.filter((r) => r.brand === brand);

    brandStats[brand] = {
      brand,
      totalBookings: allBrandConfirmed.length,
      todayBookings: todayBrandConfirmed.length,
      yesterdayBookings: yesterdayConfirmed.filter((r) => r.brand === brand).length,
    };
  });

  const countryMap = {};
  confirmed.forEach((r) => {
    if (!r.country) return;
    const countryKey = r.country.trim();
    if (!countryMap[countryKey]) {
      countryMap[countryKey] = { country: countryKey, bookings: 0 };
    }
    countryMap[countryKey].bookings++;
  });

  const countryStats = Object.values(countryMap)
    .sort((a, b) => b.bookings - a.bookings)
    .slice(0, 10);

  const todayCountryMap = {};
  todayConfirmed.forEach((r) => {
    if (!r.country) return;
    const countryKey = r.country.trim();
    if (!todayCountryMap[countryKey]) {
      todayCountryMap[countryKey] = { country: countryKey, bookings: 0 };
    }
    todayCountryMap[countryKey].bookings++;
  });

  const todayCountryStats = Object.values(todayCountryMap)
    .sort((a, b) => b.bookings - a.bookings)
    .slice(0, 10);

  const latestReservations = [...reservations]
    .sort((a, b) => {
      const da = a.receivedAtDate ? a.receivedAtDate.getTime() : 0;
      const db = b.receivedAtDate ? b.receivedAtDate.getTime() : 0;
      return db - da;
    })
    .slice(0, 30);

  const leaderboard = BRANDS.map((brand) => brandStats[brand])
    .sort((a, b) => b.todayBookings - a.todayBookings);

  const dailyGoal = parseInt(process.env.DAILY_GOAL) || 200;
  const dailyProgress = Math.min((todayConfirmed.length / dailyGoal) * 100, 100);

  const hourlyMap = {};
  todayConfirmed.forEach((r) => {
    if (!r.receivedAtDate) return;
    const hour = hourOf(r.receivedAtDate);
    hourlyMap[hour] = (hourlyMap[hour] || 0) + 1;
  });

  const hourlyData = Array.from({ length: 24 }, (_, h) => ({
    hour: h,
    bookings: hourlyMap[h] || 0,
  }));

  return {
    meta: {
      updatedAt: now.toISOString(),
      totalReservations: reservations.length,
      totalConfirmedReservations: confirmed.length,
      totalThisMonth: thisMonthConfirmed.length,
      lastMonthToDate: lastMonthToDate.length,
      totalLastMonth: lastMonthConfirmed.length,
      today,
      timeZone: require("./time").currentZone(),
    },
    todayStats: {
      totalBookings: todayConfirmed.length,
      yesterdayBookings: yesterdayConfirmed.length,
      dailyGoal,
      dailyProgress,
    },
    brandStats,
    countryStats,
    todayCountryStats,
    latestReservations,
    leaderboard,
    hourlyData,
  };
}

// ── Reservations explorer ───────────────────────────────
// Filters: country, brand, status, period (today|yesterday|month|all|custom),
// from/to (YYYY-MM-DD, with period=custom), q (search), limit, offset.
// `summary` follows the country/brand filters only, so choosing a country
// always shows its today / yesterday / this-month / total figures.
function queryReservations(reservations, params = {}) {
  const norm = (v) => String(v || "").toUpperCase().trim();
  const country = norm(params.country);
  const brand = norm(params.brand);
  const status = norm(params.status);
  const period = String(params.period || "all").toLowerCase();
  const q = norm(params.q);
  const limit = Math.min(Math.max(parseInt(params.limit) || 50, 1), 500);
  const offset = Math.max(parseInt(params.offset) || 0, 0);

  const isCancelled = (s) => ["CANCELED", "CANCELLED"].includes(norm(s));

  const location = String(params.location || "").trim();
  const scoped = reservations.filter((r) =>
    (!country || country === "ALL" || norm(r.country) === country) &&
    (!brand || brand === "ALL" || r.brand === brand) &&
    (!location || pickupOf(r)?.key === location)
  );

  const scopedConfirmed = scoped.filter((r) => isConfirmed(r.status));
  const summary = {
    today: scopedConfirmed.filter((r) => isToday(r.receivedAtDate)).length,
    yesterday: scopedConfirmed.filter((r) => isYesterday(r.receivedAtDate)).length,
    thisMonth: scopedConfirmed.filter((r) => isThisMonth(r.receivedAtDate)).length,
    total: scopedConfirmed.length,
    cancelled: scoped.filter((r) => isCancelled(r.status)).length,
  };

  const inPeriod = (r) => {
    const d = r.receivedAtDate;
    if (period === "today") return isToday(d);
    if (period === "yesterday") return isYesterday(d);
    if (period === "month") return isThisMonth(d);
    if (period === "custom") {
      const key = dayKey(d);
      if (!key) return false;
      if (params.from && key < params.from) return false;
      if (params.to && key > params.to) return false;
      return true;
    }
    return true;
  };

  const matchesStatus = (r) => {
    if (!status || status === "ALL") return true;
    if (status === "CANCELLED" || status === "CANCELED") return isCancelled(r.status);
    return norm(r.status) === status;
  };

  const matchesSearch = (r) => {
    if (!q) return true;
    if (norm(r.reservationNumber).includes(q) || norm(r.country).includes(q)) return true;
    return Object.values(r.details || {}).some((v) => norm(v).includes(q));
  };

  const filtered = scoped
    .filter((r) => inPeriod(r) && matchesStatus(r) && matchesSearch(r))
    .sort((a, b) => (b.receivedAtDate?.getTime() || 0) - (a.receivedAtDate?.getTime() || 0));

  // Country list (all brands/periods) for the picker, busiest first
  const countryCounts = {};
  reservations.forEach((r) => {
    const c = String(r.country || "").trim();
    if (!c) return;
    const key = c.toUpperCase();
    if (!countryCounts[key]) countryCounts[key] = { country: c, total: 0 };
    if (isConfirmed(r.status)) countryCounts[key].total++;
  });

  const detailColumns = new Set();
  reservations.forEach((r) => Object.keys(r.details || {}).forEach((k) => detailColumns.add(k)));

  return {
    summary,
    countries: Object.values(countryCounts).sort((a, b) => b.total - a.total),
    detailColumns: [...detailColumns],
    totalItems: filtered.length,
    items: filtered.slice(offset, offset + limit),
    offset,
    limit,
  };
}

// ── Locations: reservations grouped by pick-up airport ──────────────
function queryLocations(reservations, params = {}) {
  const norm = (v) => String(v || "").toUpperCase().trim();
  const brand = norm(params.brand);
  const period = String(params.period || "all").toLowerCase();
  const isCancelled = (s) => ["CANCELED", "CANCELLED"].includes(norm(s));
  const inPeriod = (d) =>
    period === "today" ? isToday(d) :
    period === "yesterday" ? isYesterday(d) :
    period === "month" ? isThisMonth(d) : true;
  const sameDay = (raw, test) => test(parseDate(raw));
  const today = todayKey();
  const in7Days = (raw) => {
    const key = dayKey(parseDate(raw));
    return key !== null && key >= today && key <= addDaysKey(today, 7);
  };

  const map = new Map();
  const entry = (loc) => {
    if (!map.has(loc.key)) {
      map.set(loc.key, {
        ...loc,
        names: {},
        sheetCountries: {},
        reservations: 0, cancelled: 0, today: 0, thisMonth: 0,
        byBrand: { UNITED: 0, MOVIS: 0, DRIVO: 0 },
        pickupsToday: 0, returnsToday: 0, upcoming7d: 0,
        lastReservationAt: null,
      });
    }
    return map.get(loc.key);
  };

  let unassigned = 0;
  const brandTotals = { UNITED: 0, MOVIS: 0, DRIVO: 0 };

  for (const r of reservations) {
    if (brand && brand !== "ALL" && r.brand !== brand) continue;
    const confirmed = isConfirmed(r.status);
    const pick = pickupOf(r);
    if (!pick) { if (confirmed && inPeriod(r.receivedAtDate)) unassigned++; continue; }
    const e = entry(pick);
    e.names[pick.name] = (e.names[pick.name] || 0) + 1;
    if (r.country) e.sheetCountries[r.country] = (e.sheetCountries[r.country] || 0) + 1;

    if (isCancelled(r.status)) { if (inPeriod(r.receivedAtDate)) e.cancelled++; continue; }
    if (!confirmed) continue;

    // operational counts follow the pick-up / drop-off dates, not the period
    const pDate = detail(r, PICKUP_DATE);
    if (sameDay(pDate, isToday)) e.pickupsToday++;
    if (in7Days(pDate)) e.upcoming7d++;
    if (isToday(r.receivedAtDate)) e.today++;
    if (isThisMonth(r.receivedAtDate)) e.thisMonth++;
    const t = r.receivedAtDate?.getTime?.() || 0;
    if (t > (e.lastReservationAt || 0)) e.lastReservationAt = t;

    if (inPeriod(r.receivedAtDate)) {
      e.reservations++;
      if (e.byBrand[r.brand] !== undefined) e.byBrand[r.brand]++;
      if (brandTotals[r.brand] !== undefined) brandTotals[r.brand]++;
    }

    // returns: drop-off at this or another location today
    const drop = resolveLocation(detail(r, DROPOFF_LOC)) || pick;
    if (sameDay(detail(r, DROPOFF_DATE), isToday)) entry(drop).returnsToday++;
  }

  const top = (obj) => Object.entries(obj).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
  let items = [...map.values()].map((e) => {
    const { names, sheetCountries, ...rest } = e;
    return {
      ...rest,
      name: top(names) || e.name,
      sheetCountry: top(sheetCountries),
      lastReservationAt: e.lastReservationAt ? new Date(e.lastReservationAt).toISOString() : null,
    };
  });

  const q = norm(params.q);
  const all = items;
  if (q) {
    items = items.filter((l) =>
      [l.code, l.name, l.airportName, l.city, l.sheetCountry].some((v) => norm(v).includes(q)));
  }
  items.sort((a, b) => b.reservations - a.reservations || b.pickupsToday - a.pickupsToday || a.name.localeCompare(b.name));

  const active = all.filter((l) => l.reservations > 0 || l.pickupsToday > 0 || l.returnsToday > 0);
  const brandLocations = (b) => all.filter((l) => l.byBrand[b] > 0).length;
  return {
    summary: {
      locations: active.length,
      countries: new Set(active.map((l) => l.countryCode || norm(l.sheetCountry)).filter(Boolean)).size,
      reservations: all.reduce((s, l) => s + l.reservations, 0),
      pickupsToday: all.reduce((s, l) => s + l.pickupsToday, 0),
      returnsToday: all.reduce((s, l) => s + l.returnsToday, 0),
      unassigned,
      unmapped: active.filter((l) => l.lat == null).length,
      byBrand: Object.fromEntries(Object.keys(brandTotals).map((b) => [b, { locations: brandLocations(b), reservations: brandTotals[b] }])),
    },
    items,
  };
}

let sheetsApi = null;
function getSheetsApi() {
  if (!sheetsApi) sheetsApi = google.sheets({ version: "v4", auth: getAuthClient() });
  return sheetsApi;
}
/** Tests use an in-memory Sheets API. */
function setSheetsApi(api) { sheetsApi = api; }

module.exports = { getSheetsApi, setSheetsApi, fetchSheetData, buildDashboardData, queryReservations, queryLocations, parseDate, isConfirmed, dayKey };
