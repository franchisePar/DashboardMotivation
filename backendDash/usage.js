// Anonymous usage of the public dashboard, per device.
//
// Every browser that opens the dashboard has a random device id (no
// account, no IP stored). Over the live socket it reports its device,
// browser, screen size, time zone, language and the page on screen. The
// server adds up opens and time on screen per page in memory and writes
// one row per device per day to the "Usage" tab every few minutes.
// Admins see it live on /admin (Usage) and can reload screens remotely.
const express = require("express");
const store = require("./store");
const { requireAdmin, wrap, httpError } = require("./auth");
const { addHistory } = require("./history");
const { dayKey, addDaysKey, inZone, DEFAULT_VIEWER_TZ } = require("./time");

const TAB = "Usage";
const HEADERS = [
  "day", "deviceId", "name", "opens", "minutes", "pages", "deviceType", "browser", "os", "screen", "viewport",
  "timeZone", "language", "screenMode", "performance", "build", "lastSeen",
];
const DEVICES_TAB = "Devices";
const DEVICES_HEADERS = ["deviceId", "label", "updatedAt", "updatedBy"];
const FLUSH_MS = Math.max(60e3, parseInt(process.env.USAGE_FLUSH_MS) || 5 * 60e3);
const PAGES = ["Live Dashboard", "Reservations", "Locations", "Analytics", "Settings"];

const today = () => inZone(DEFAULT_VIEWER_TZ, () => dayKey(new Date()));
const clip = (v, n = 80) => String(v ?? "").replace(/[\r\n\t]/g, " ").slice(0, n);

// ── State ──────────────────────────────────────────────
const sessions = new Map(); // socket.id -> { deviceId, page, since, connectedAt, info }
const days = new Map(); // `${day}|${deviceId}` -> day stat
let labels = new Map(); // deviceId -> admin label
let loaded = false;
let writeOk = true;

function stat(day, deviceId) {
  const key = `${day}|${deviceId}`;
  if (!days.has(key)) days.set(key, { day, deviceId, opens: 0, seconds: 0, pages: {}, info: {}, lastSeen: null, dirty: false, _row: null });
  return days.get(key);
}

function addTime(s, now = Date.now()) {
  const secs = Math.max(0, (now - s.since) / 1000);
  s.since = now;
  if (!secs) return;
  const d = stat(today(), s.deviceId);
  d.seconds += secs;
  d.pages[s.page] = (d.pages[s.page] || 0) + secs;
  d.lastSeen = new Date(now).toISOString();
  d.info = s.info;
  d.dirty = true;
}

const pagesText = (pages) => Object.entries(pages)
  .sort((a, b) => b[1] - a[1])
  .map(([p, s]) => `${p}=${Math.round(s / 6) / 10}`)
  .join("; ");
const parsePages = (txt) => Object.fromEntries(String(txt || "").split(/;\s*/).filter(Boolean).map((kv) => {
  const i = kv.lastIndexOf("=");
  return [kv.slice(0, i), (parseFloat(kv.slice(i + 1)) || 0) * 60];
}));

function toRow(d) {
  const i = d.info || {};
  return {
    day: d.day, deviceId: d.deviceId, name: i.name || "", opens: d.opens, minutes: Math.round(d.seconds / 6) / 10,
    pages: pagesText(d.pages), deviceType: i.deviceType, browser: i.browser, os: i.os, screen: i.screen, viewport: i.viewport,
    timeZone: i.timeZone, language: i.language, screenMode: i.screenMode ? "yes" : "no", performance: i.performance,
    build: i.build, lastSeen: d.lastSeen || "",
  };
}
function fromRow(r) {
  return {
    day: r.day, deviceId: r.deviceId, opens: Number(r.opens) || 0, seconds: (Number(r.minutes) || 0) * 60,
    pages: parsePages(r.pages), lastSeen: r.lastSeen || null, dirty: false, _row: r._row,
    info: {
      name: r.name, deviceType: r.deviceType, browser: r.browser, os: r.os, screen: r.screen, viewport: r.viewport,
      timeZone: r.timeZone, language: r.language, screenMode: r.screenMode === "yes", performance: r.performance, build: r.build,
    },
  };
}

// ── Sheet sync ─────────────────────────────────────────
async function loadToday() {
  try {
    const rows = await store.readTabIfExists(TAB);
    const day = today();
    for (const r of rows) {
      if (r.day !== day || !r.deviceId) continue;
      const key = `${r.day}|${r.deviceId}`;
      const mem = days.get(key);
      const fromSheet = fromRow(r);
      if (mem) { // merge time counted before the sheet was read
        mem.opens += fromSheet.opens; mem.seconds += fromSheet.seconds; mem._row = r._row;
        for (const [p, s] of Object.entries(fromSheet.pages)) mem.pages[p] = (mem.pages[p] || 0) + s;
      } else days.set(key, fromSheet);
    }
    labels = new Map((await store.readTabIfExists(DEVICES_TAB)).filter((d) => d.deviceId).map((d) => [d.deviceId, d.label]));
    loaded = true;
  } catch (err) {
    console.error("Usage load:", err.message);
  }
}

let flushing = false;
async function flush() {
  if (flushing) return;
  flushing = true;
  try {
    if (!loaded) await loadToday();
    const now = Date.now();
    for (const s of sessions.values()) if (s.deviceId) addTime(s, now);
    const dirty = [...days.values()].filter((d) => d.dirty);
    if (dirty.length) {
      const updates = dirty.filter((d) => d._row);
      const inserts = dirty.filter((d) => !d._row);
      if (updates.length) await store.updateRows(TAB, HEADERS, updates.map((d) => ({ row: d._row, obj: toRow(d) })));
      if (inserts.length) {
        await store.appendRows(TAB, HEADERS, inserts.map(toRow));
        // learn the row numbers of what was just added
        const rows = await store.readTab(TAB, HEADERS);
        const index = new Map(rows.map((r) => [`${r.day}|${r.deviceId}`, r._row]));
        inserts.forEach((d) => { d._row = index.get(`${d.day}|${d.deviceId}`) || null; });
      }
      dirty.forEach((d) => { d.dirty = false; });
    }
    // keep only today's counters in memory (older days are in the sheet)
    const day = today();
    for (const [k, d] of days) if (d.day !== day && !d.dirty) days.delete(k);
    writeOk = true;
  } catch (err) {
    writeOk = false;
    console.error("Usage flush:", err.message);
  } finally {
    flushing = false;
  }
}

// ── Socket side ────────────────────────────────────────
function cleanInfo(raw = {}) {
  return {
    name: clip(raw.name, 60),
    deviceType: clip(raw.deviceType, 20), browser: clip(raw.browser, 40), os: clip(raw.os, 40),
    screen: clip(raw.screen, 20), viewport: clip(raw.viewport, 20), timeZone: clip(raw.timeZone, 64),
    language: clip(raw.language, 20), screenMode: Boolean(raw.screenMode), performance: clip(raw.performance, 10),
    build: clip(raw.build, 20),
  };
}

function attachUsage(io) {
  io.on("connection", (socket) => {
    const s = { deviceId: null, page: "Live Dashboard", since: Date.now(), connectedAt: Date.now(), info: {} };
    sessions.set(socket.id, s);

    socket.on("hello", (raw = {}) => {
      const id = clip(raw.deviceId, 40);
      if (!/^[a-zA-Z0-9_-]{8,40}$/.test(id)) return;
      if (s.deviceId) addTime(s);
      s.deviceId = id;
      s.info = cleanInfo(raw);
      s.page = PAGES.includes(raw.page) ? raw.page : "Live Dashboard";
      s.since = Date.now();
      socket.data.deviceId = id;
      socket.join(`device:${id}`);
      if (s.info.screenMode) socket.join("screens");
      const d = stat(today(), id);
      d.opens += 1; d.info = s.info; d.lastSeen = new Date().toISOString(); d.dirty = true;
    });

    socket.on("usage", (raw = {}) => {
      if (!s.deviceId) return;
      addTime(s);
      if (PAGES.includes(raw.page)) s.page = raw.page;
      if (raw.info) {
        s.info = { ...s.info, ...cleanInfo({ ...s.info, ...raw.info }) };
        if (s.info.screenMode) socket.join("screens"); else socket.leave("screens");
      }
    });

    socket.on("disconnect", () => {
      if (s.deviceId) addTime(s);
      sessions.delete(socket.id);
    });
  });

  setTimeout(loadToday, 5000);
  setInterval(flush, FLUSH_MS).unref?.();
}

// ── Admin API ──────────────────────────────────────────
function createUsageRouter(io, { flushNow = flush } = {}) {
  const router = express.Router();
  router.use(requireAdmin);

  router.get("/", wrap(async (req, res) => {
    const daysBack = Math.min(Math.max(parseInt(req.query.days) || 30, 1), 366);
    const now = Date.now();
    for (const s of sessions.values()) if (s.deviceId) addTime(s, now);
    const day = today();
    const from = addDaysKey(day, -(daysBack - 1));

    // sheet rows (older days) + memory (today, not yet written)
    const sheetRows = (await store.readTabIfExists(TAB)).filter((r) => r.deviceId && r.day >= from);
    const byKey = new Map(sheetRows.map((r) => [`${r.day}|${r.deviceId}`, fromRow(r)]));
    for (const [k, d] of days) if (d.day >= from) byKey.set(k, d);
    const all = [...byKey.values()];

    const live = [...sessions.entries()].filter(([, s]) => s.deviceId).map(([sid, s]) => ({
      socket: sid, deviceId: s.deviceId, label: labels.get(s.deviceId) || "", page: s.page,
      connectedAt: new Date(s.connectedAt).toISOString(), info: s.info,
    }));

    const devices = new Map();
    for (const d of all) {
      const e = devices.get(d.deviceId) || { deviceId: d.deviceId, label: labels.get(d.deviceId) || "", days: 0, opens: 0, seconds: 0, pages: {}, lastSeen: null, info: {} };
      e.days += 1; e.opens += d.opens; e.seconds += d.seconds;
      for (const [p, s] of Object.entries(d.pages)) e.pages[p] = (e.pages[p] || 0) + s;
      if (!e.lastSeen || (d.lastSeen && d.lastSeen > e.lastSeen)) { e.lastSeen = d.lastSeen; e.info = d.info; }
      devices.set(d.deviceId, e);
    }
    const online = new Set(live.map((l) => l.deviceId));

    const daily = [];
    for (let k = from; k <= day; k = addDaysKey(k, 1)) {
      const rows = all.filter((d) => d.day === k);
      daily.push({ day: k, devices: rows.length, seconds: rows.reduce((s, d) => s + d.seconds, 0), opens: rows.reduce((s, d) => s + d.opens, 0) });
    }
    const pages = {};
    all.forEach((d) => Object.entries(d.pages).forEach(([p, s]) => { pages[p] = (pages[p] || 0) + s; }));
    const todayRows = all.filter((d) => d.day === day);

    res.json({
      range: { from, to: day, days: daysBack },
      summary: {
        onlineNow: online.size,
        screensOnline: live.filter((l) => l.info.screenMode).length,
        devicesToday: todayRows.length,
        secondsToday: todayRows.reduce((s, d) => s + d.seconds, 0),
        devicesInRange: devices.size,
        opensInRange: all.reduce((s, d) => s + d.opens, 0),
      },
      live,
      devices: [...devices.values()].map((d) => ({ ...d, online: online.has(d.deviceId) })).sort((a, b) => (b.lastSeen || "").localeCompare(a.lastSeen || "")),
      daily,
      pages: Object.entries(pages).map(([page, seconds]) => ({ page, seconds })).sort((a, b) => b.seconds - a.seconds),
      saving: { ok: writeOk, everyMinutes: Math.round(FLUSH_MS / 60e3) },
    });
  }));

  // reload screens remotely: { target: "screens" | "all" | deviceId }
  router.post("/reload", wrap(async (req, res) => {
    const target = String(req.body.target || "screens");
    let room;
    if (target === "all") room = null;
    else if (target === "screens") room = "screens";
    else if (/^[a-zA-Z0-9_-]{8,40}$/.test(target)) room = `device:${target}`;
    else throw httpError(400, "Unknown target.");
    const count = room ? (io.sockets.adapter.rooms.get(room)?.size || 0) : io.engine.clientsCount;
    (room ? io.to(room) : io).emit("reload_screens", { at: Date.now() });
    await addHistory({ by: req.admin.email, action: "reload screens", note: target === "all" ? "every open dashboard" : target === "screens" ? "all screens" : `device ${labels.get(target) || target}` }).catch(() => {});
    res.json({ ok: true, count });
  }));

  // admin label for a device ("Office TV", "Partner Malta"…)
  router.post("/devices/:id/label", wrap(async (req, res) => {
    const id = req.params.id;
    if (!/^[a-zA-Z0-9_-]{8,40}$/.test(id)) throw httpError(400, "Unknown device.");
    const label = clip(req.body.label, 60).trim();
    const rows = await store.readTab(DEVICES_TAB, DEVICES_HEADERS);
    const row = rows.find((r) => r.deviceId === id);
    const obj = { deviceId: id, label, updatedAt: new Date().toISOString(), updatedBy: req.admin.email };
    if (row) await store.updateRow(DEVICES_TAB, DEVICES_HEADERS, row._row, obj, row);
    else await store.appendRows(DEVICES_TAB, DEVICES_HEADERS, [obj]);
    if (label) labels.set(id, label); else labels.delete(id);
    res.json({ ok: true });
  }));

  router.post("/flush", wrap(async (req, res) => { await flushNow(); res.json({ ok: writeOk }); }));
  return router;
}

module.exports = { attachUsage, createUsageRouter, flushUsage: flush };
