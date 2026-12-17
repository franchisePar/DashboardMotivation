const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const cors = require("cors");
require("dotenv").config();

// ═══════════════════════════════════════════════════════════
// FIXED: Load sheets.js normally — no cache hacking
// ═══════════════════════════════════════════════════════════
const { fetchSheetData, buildDashboardData, queryReservations, queryLocations } = require("./sheets");
const { queryAnalytics } = require("./analytics");
const { inZone, validZone, DEFAULT_VIEWER_TZ, SHEET_TZ } = require("./time");
console.log("📄 sheets.js loaded successfully");

// ── State ───────────────────────────────────────────────
let cachedData = null; // dashboard in the default zone
const zoneCache = new Map(); // time zone -> dashboard built from the current rows
let cachedReservations = null; // raw rows from the last poll, reused by /api/reservations
let lastMaxRow = 0; // highest sheet row seen (new bookings appear below it)
let isFetching = false;
let lastManualRefresh = 0;
// status shown on the Settings page
const status = { startedAt: new Date(), lastFetchAt: null, lastSuccessAt: null, lastError: null, lastDurationMs: null };

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: "*", methods: ["GET", "POST"] },
});

app.set("trust proxy", 1); // Render sits behind a proxy: real visitor IPs for rate limiting
app.use(cors());
app.use(express.json({ limit: "200kb" }));

// Admin side (/admin page): accounts, sign-in, data management
const { router: adminRouter } = require("./auth");
const { createDataRouter, applyHidden } = require("./data");
app.use("/api/admin", adminRouter);
// data edits refresh every open dashboard right away
app.use("/api/admin/data", createDataRouter({ onChange: () => updateDashboard({ force: true }) }));

// Admin → Revenue (corrections, missing prices) and Fleet (+ the public Fleet page)
const getReservations = async () => cachedReservations || (cachedReservations = await loadReservations());
const { createRevenueRouter, activeAdjustments } = require("./revenue");
app.use("/api/admin/revenue", createRevenueRouter({ getReservations, onChange: () => updateDashboard({ force: true }) }));
const { createFleetRouters } = require("./fleet");
const fleet = createFleetRouters({ io, getReservations });
app.use("/api/admin/fleet", fleet.adminRouter);
app.use("/api/fleet", fleet.publicRouter);
const { createTargetRouters } = require("./targets");
const targets = createTargetRouters({ io, getReservations });
app.use("/api/admin/targets", targets.adminRouter);
app.use("/api/targets", targets.publicRouter);

// anonymous usage per device (Usage tab) + remote reload of screens
const { attachUsage, createUsageRouter, flushUsage } = require("./usage");
app.use("/api/admin/usage", createUsageRouter(io));
attachUsage(io);
// Render stops the service with SIGTERM: save the usage counted so far
process.on("SIGTERM", () => {
  flushUsage().finally(() => process.exit(0));
  setTimeout(() => process.exit(0), 8000).unref();
});

// rows the admins hid are left out of everything the dashboard shows
async function loadReservations() {
  return applyHidden(await fetchSheetData());
}

// Every open dashboard sees "today" in its own time zone: sockets join a
// room per zone and each zone in use gets its own computed dashboard.
const zoneRoom = (tz) => `tz:${tz}`;
function dashboardFor(tz, reservations = cachedReservations) {
  if (!reservations) return null;
  if (!zoneCache.has(tz)) zoneCache.set(tz, inZone(tz, () => buildDashboardData(reservations)));
  return zoneCache.get(tz);
}
function zonesInUse() {
  const zones = [];
  for (const name of io.sockets.adapter.rooms.keys()) if (name.startsWith("tz:")) zones.push(name.slice(3));
  return zones;
}

// ── Fetch & Broadcast ───────────────────────────────────
let refreshQueued = false;
async function updateDashboard({ force = false } = {}) {
  if (isFetching) { if (force) refreshQueued = true; return; }
  isFetching = true;

  try {
    io.emit("loading");

    // FIXED: Use the normally-required module — no cache clearing
    const t0 = Date.now();
    status.lastFetchAt = new Date();
    const reservations = await loadReservations();
    status.lastDurationMs = Date.now() - t0;
    status.lastSuccessAt = new Date();
    status.lastError = null;
    zoneCache.clear();
    cachedReservations = reservations;
    const dashboard = dashboardFor(DEFAULT_VIEWER_TZ, reservations);

    // DEBUG: Log exact emission
    console.log("\n🔴🔴🔴 EMITTING DASHBOARD_UPDATE 🔴🔴🔴");
    console.log("todayStats:", JSON.stringify(dashboard.todayStats));
    console.log("brandStats:", JSON.stringify(dashboard.brandStats));
    console.log("todayCountryStats:", JSON.stringify(dashboard.todayCountryStats));
    console.log("meta:", JSON.stringify(dashboard.meta));
    console.log("🔴🔴🔴 END EMIT 🔴🔴🔴\n");

    // Detect new bookings: rows further down the sheet than any seen before
    // (unhiding an older row or an edit never counts as a new booking)
    const maxRow = reservations.reduce((m, r) => Math.max(m, r.sheetRow || 0), 0);
    if (lastMaxRow > 0 && maxRow > lastMaxRow) {
      reservations
        .filter((r) => r.sheetRow > lastMaxRow)
        .forEach((booking) => io.emit("new_booking", { booking, timestamp: new Date().toISOString() }));
    }
    lastMaxRow = Math.max(lastMaxRow, maxRow);

    cachedData = dashboard;
    for (const tz of zonesInUse()) io.to(zoneRoom(tz)).emit("dashboard_update", dashboardFor(tz, reservations));
    console.log(`[${new Date().toLocaleTimeString()}] Updated — ${reservations.length} rows, ${dashboard.todayStats.totalBookings} today`);
  } catch (err) {
    console.error("Update failed:", err.message);
    status.lastError = { message: err.message, at: new Date() };
    console.error("Stack:", err.stack);  // FIXED: Log full stack for debugging
    io.emit("error", { message: err.message });
  } finally {
    isFetching = false;
    if (refreshQueued) { refreshQueued = false; setTimeout(() => updateDashboard(), 0); }
  }
}

// ── Routes ──────────────────────────────────────────────
app.get("/api/health", (req, res) => {
  const rows = cachedReservations || [];
  const detailColumns = new Set();
  rows.forEach((r) => Object.keys(r.details || {}).forEach((k) => detailColumns.add(k)));
  res.json({
    status: status.lastError && (!status.lastSuccessAt || status.lastError.at > status.lastSuccessAt) ? "degraded" : "ok",
    clients: io.engine.clientsCount,
    version: require("./package.json").version,
    uptimeSeconds: Math.round(process.uptime()),
    startedAt: status.startedAt,
    lastFetchAt: status.lastFetchAt,
    lastSuccessAt: status.lastSuccessAt,
    lastDurationMs: status.lastDurationMs,
    lastError: status.lastError,
    pollIntervalSeconds: POLL_INTERVAL / 1000,
    rows: rows.length,
    confirmed: rows.filter((r) => String(r.status).toUpperCase() === "CONFIRMED").length,
    detailColumns: [...detailColumns],
    sheetTimeZone: SHEET_TZ,
    viewerTimeZone: validZone(req.query.tz) || DEFAULT_VIEWER_TZ,
  });
});

app.get("/api/dashboard", async (req, res) => {
  try {
    // FIXED: Use fresh fetch, not cache-hacked require
    const reservations = await loadReservations();
    const dashboard = inZone(req.query.tz, () => buildDashboardData(reservations));

    console.log("🌐 API /api/dashboard — brandStats:", JSON.stringify(dashboard.brandStats));
    res.json(dashboard);
  } catch (err) {
    console.error("API error:", err.message);
    console.error("Stack:", err.stack);  // FIXED: Log full stack
    res.status(500).json({ error: err.message });
  }
});

// Reservations explorer — served from the last poll, so it costs no extra
// Google Sheets quota. Falls back to a fresh fetch before the first poll.
app.get("/api/reservations", async (req, res) => {
  try {
    if (!cachedReservations) cachedReservations = await loadReservations();
    res.json(inZone(req.query.tz, () => queryReservations(cachedReservations, req.query)));
  } catch (err) {
    console.error("API /api/reservations error:", err.message);
    res.status(500).json({ error: err.message });
  }
});

// Locations (reservations per pick-up airport, with map coordinates)
app.get("/api/locations", async (req, res) => {
  try {
    if (!cachedReservations) cachedReservations = await loadReservations();
    res.json(inZone(req.query.tz, () => queryLocations(cachedReservations, req.query)));
  } catch (err) {
    console.error("API /api/locations error:", err.message);
    res.status(500).json({ error: err.message });
  }
});

// Analytics: every statistic for a date range, compared with the previous period
app.get("/api/analytics", async (req, res) => {
  try {
    if (!cachedReservations) cachedReservations = await loadReservations();
    const adjustments = await activeAdjustments(); // Admin → Revenue corrections
    res.json(inZone(req.query.tz, () => queryAnalytics(cachedReservations, req.query, adjustments)));
  } catch (err) {
    console.error("API /api/analytics error:", err.message);
    res.status(500).json({ error: err.message });
  }
});

// Calendar: pick-ups and returns per day, and the list of one day
const { queryCalendar, queryCalendarDay } = require("./calendar");
app.get("/api/calendar", async (req, res) => {
  try {
    const reservations = await getReservations();
    res.json(inZone(req.query.tz, () => queryCalendar(reservations, req.query)));
  } catch (err) {
    console.error("API /api/calendar error:", err.message);
    res.status(500).json({ error: err.message });
  }
});
app.get("/api/calendar/day", async (req, res) => {
  try {
    const reservations = await getReservations();
    res.json(inZone(req.query.tz, () => queryCalendarDay(reservations, req.query)));
  } catch (err) {
    console.error("API /api/calendar/day error:", err.message);
    res.status(500).json({ error: err.message });
  }
});

// Alerts: worked out from the bookings, the fleet and the sync status
const { buildAlerts } = require("./alerts");
const { loadFleet, activeCars, publicCar } = require("./fleet");
app.get("/api/alerts", async (req, res) => {
  try {
    const reservations = cachedReservations || [];
    let cars = [];
    try { cars = activeCars(await loadFleet()).map(publicCar); } catch { /* alerts without the fleet */ }
    const alerts = inZone(req.query.tz, () => buildAlerts({ reservations, cars, sync: { ...status, pollMs: POLL_INTERVAL } }));
    res.json({ alerts, at: new Date().toISOString() });
  } catch (err) {
    console.error("API /api/alerts error:", err.message);
    res.status(500).json({ error: err.message });
  }
});

// ── Socket.IO ───────────────────────────────────────────
io.on("connection", (socket) => {
  console.log("Client connected:", socket.id);

  const tz = validZone(socket.handshake.query?.tz) || DEFAULT_VIEWER_TZ;
  socket.data.tz = tz;
  socket.join(zoneRoom(tz));

  // Send cached data to new client, in its time zone
  if (cachedReservations) {
    socket.emit("dashboard_update", dashboardFor(tz));
  } else {
    // Force immediate refresh for new clients
    console.log("No cache yet, refreshing for new client...");
    updateDashboard();
  }

  // "Refresh now" button: read the sheet again (at most every 10 s)
  socket.on("request_refresh", () => {
    if (Date.now() - lastManualRefresh < 10000) {
      if (cachedReservations) socket.emit("dashboard_update", dashboardFor(socket.data.tz));
      return;
    }
    lastManualRefresh = Date.now();
    updateDashboard();
  });

  socket.on("disconnect", () => {
    console.log("Client disconnected:", socket.id);
  });
});

// ── Polling ─────────────────────────────────────────────
const POLL_INTERVAL = parseInt(process.env.POLL_INTERVAL) || 30000;
setInterval(updateDashboard, POLL_INTERVAL);

// Initial fetch
updateDashboard();

// ── Start ───────────────────────────────────────────────
const PORT = process.env.PORT || 3001;
server.listen(PORT, () => {
  console.log(`🚀 Server on port ${PORT}`);
  console.log(`📊 Polling every ${POLL_INTERVAL / 1000}s`);
});