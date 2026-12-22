// Admin → Revenue: make the revenue on the dashboard match what was really
// earned, when old bookings arrived without a price.
//
// Two tools, both kept in the Google Sheet and undoable from History:
//   1. Corrections ("Revenue" tab): per month and brand, either the real
//      revenue of the month ("set") or extra revenue on top ("add"). The
//      Analytics page adds them to its revenue figures.
//   2. Fill missing prices: writes a price into the "Total Price" cell of
//      confirmed bookings that have none (a fixed amount per booking, or an
//      amount per rental day). Each written cell is listed in the
//      "PriceFills" tab so the whole fill can be undone.
const crypto = require("crypto");
const express = require("express");
const store = require("./store");
const { requireAdmin, wrap, httpError } = require("./auth");
const { addHistory } = require("./history");
const { loadRaw, registerUndo, invalidateRaw } = require("./data");
const { isConfirmed } = require("./sheets");
const { dayKey, inZone } = require("./time");
const { priceOf, rentalDays, mainCurrencyOf, revenueCorrections, parsePrice, BRANDS } = require("./analytics");
const { detail } = require("./locations");

const TAB = "Revenue";
const HEADERS = ["id", "month", "brand", "mode", "amount", "currency", "note", "createdAt", "createdBy", "removedAt", "removedBy"];
const FILLS_TAB = "PriceFills";
const FILLS_HEADERS = ["batch", "row", "reservation", "oldValue", "newValue", "at"];
const MAX_FILL = 5000;

const norm = (v) => String(v || "").toUpperCase().trim();
const MONTH = /^\d{4}-\d{2}$/;
const round2 = (n) => Math.round(n * 100) / 100;

// ── Corrections (cached: the public Analytics page reads them often) ──
let cache = { list: [], at: 0 };
async function loadAdjustments(force = false) {
  if (!force && Date.now() - cache.at < 20e3) return cache.list;
  try {
    const rows = await store.readTabIfExists(TAB);
    cache = {
      at: Date.now(),
      list: rows.filter((r) => r.id).map((r) => ({ ...r, brand: norm(r.brand), currency: norm(r.currency), mode: r.mode === "set" ? "set" : "add" })),
    };
  } catch (err) {
    console.error("Revenue tab:", err.message); // keep the previous list
    cache.at = Date.now();
  }
  return cache.list;
}
/** Active corrections, for the Analytics page (never throws). */
const activeAdjustments = async () => (await loadAdjustments()).filter((a) => !a.removedAt);

const carGroupOf = (r) => { const g = detail(r, /car.*(group|class|category)|vehicle.*(group|class|category)|category/i); return g ? String(g).trim() : ""; };

function createRevenueRouter({ getReservations, onChange = () => {} }) {
  const router = express.Router();
  router.use(requireAdmin);
  // re-read the sheet before answering, so the admin sees the new figures
  const changed = async () => { cache.at = 0; try { await onChange(); } catch { /* the next poll catches up */ } };
  const tz = (req) => req.query.tz || req.body?.tz;

  // Month-by-month overview: bookings, how many lack a price, revenue from
  // prices, corrections and what the dashboard shows.
  router.get("/", wrap(async (req, res) => {
    const reservations = await getReservations();
    const adjustments = await loadAdjustments(req.query.fresh === "1");
    const out = inZone(tz(req), () => {
      const currency = mainCurrencyOf(reservations);
      const corr = revenueCorrections(reservations, adjustments.filter((a) => !a.removedAt), currency);
      const months = new Map(); // "YYYY-MM|BRAND"
      const groups = new Map();
      reservations.forEach((r) => {
        if (!isConfirmed(r.status) || !BRANDS.includes(r.brand)) return;
        const k = dayKey(r.receivedAtDate);
        if (!k) return;
        const key = `${k.slice(0, 7)}|${r.brand}`;
        const e = months.get(key) || { bookings: 0, priced: 0, missing: 0, otherCurrency: 0 };
        e.bookings++;
        const p = priceOf(r);
        if (!p) {
          e.missing++;
          const g = carGroupOf(r);
          if (g) groups.set(norm(g), g);
        } else if (p.currency === currency) e.priced++;
        else e.otherCurrency++;
        months.set(key, e);
      });
      corr.months.forEach((_, key) => { if (!months.has(key)) months.set(key, { bookings: 0, priced: 0, missing: 0, otherCurrency: 0 }); });
      const rows = [...months.entries()].map(([key, e]) => {
        const [month, brand] = key.split("|");
        const c = corr.months.get(key);
        const fromPrices = corr.calc.get(key) || 0;
        return {
          month, brand, ...e,
          fromPrices: round2(fromPrices),
          correction: c ? round2(c.delta) : 0,
          realSet: c?.set ?? null,
          extra: c ? round2(c.add) : 0,
          shown: round2(fromPrices + (c ? c.delta : 0)),
        };
      }).sort((a, b) => b.month.localeCompare(a.month) || BRANDS.indexOf(a.brand) - BRANDS.indexOf(b.brand));
      return { currency, rows, carGroups: [...groups.values()].sort() };
    });
    res.json({
      ...out,
      adjustments: adjustments.map(({ _row, ...a }) => a).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))),
    });
  }));

  // Add a correction: { month, brand, mode: "set"|"add", amount, currency, note }
  router.post("/adjustments", wrap(async (req, res) => {
    const month = String(req.body.month || "");
    const brand = norm(req.body.brand);
    const mode = req.body.mode === "set" ? "set" : "add";
    const amount = Number(req.body.amount);
    const currency = norm(req.body.currency).slice(0, 3);
    const note = String(req.body.note || "").slice(0, 300);
    if (!MONTH.test(month)) throw httpError(400, "Choose the month.");
    if (!BRANDS.includes(brand)) throw httpError(400, "Choose the brand.");
    if (!isFinite(amount) || Math.abs(amount) > 1e9) throw httpError(400, "Enter the amount.");
    if (mode === "set" && amount < 0) throw httpError(400, "The real revenue cannot be negative.");
    if (!/^[A-Z]{3}$/.test(currency)) throw httpError(400, "Enter the currency, e.g. EUR.");
    const a = { id: crypto.randomBytes(6).toString("hex"), month, brand, mode, amount: round2(amount), currency, note, createdAt: new Date().toISOString(), createdBy: req.admin.email };
    await store.appendRows(TAB, HEADERS, [a]);
    await addHistory({
      by: req.admin.email, action: mode === "set" ? "revenue set" : "revenue add", ref: a.id,
      field: `${brand} · ${month}`, newValue: `${mode === "set" ? "" : amount >= 0 ? "+" : ""}${a.amount} ${currency}`, note,
    });
    await changed();
    res.json({ ok: true, adjustment: a });
  }));

  async function setRemoved(id, removed, by) {
    const rows = await store.readTab(TAB, HEADERS);
    const a = rows.find((r) => r.id === id);
    if (!a) throw httpError(404, "This correction does not exist any more.");
    await store.updateRow(TAB, HEADERS, a._row, removed ? { removedAt: new Date().toISOString(), removedBy: by } : { removedAt: "", removedBy: "" }, a);
    return a;
  }

  router.delete("/adjustments/:id", wrap(async (req, res) => {
    const a = await setRemoved(req.params.id, true, req.admin.email);
    await addHistory({ by: req.admin.email, action: "revenue removed", ref: a.id, field: `${norm(a.brand)} · ${a.month}`, oldValue: `${a.mode === "set" ? "real revenue " : "+"}${a.amount} ${a.currency}`, note: a.note });
    await changed();
    res.json({ ok: true });
  }));

  registerUndo(["revenue set", "revenue add"], async (entry, { by }) => { await setRemoved(entry.ref, true, by); await changed(); });
  registerUndo("revenue removed", async (entry) => { await setRemoved(entry.ref, false, ""); await changed(); });

  // ── Fill missing prices ─────────────────────────────────
  // { brand, from: "YYYY-MM", to: "YYYY-MM", group, mode: "booking"|"day", amount, currency, dryRun }
  function candidates(reservations, q) {
    const brand = norm(q.brand);
    const group = norm(q.group);
    const from = MONTH.test(q.from || "") ? q.from : "0000-00";
    const to = MONTH.test(q.to || "") ? q.to : "9999-99";
    const list = [];
    let noDays = 0;
    reservations.forEach((r) => {
      if (!isConfirmed(r.status) || priceOf(r)) return;
      if (brand && brand !== "ALL" && r.brand !== brand) return;
      const k = dayKey(r.receivedAtDate);
      if (!k || k.slice(0, 7) < from || k.slice(0, 7) > to) return;
      if (group && norm(carGroupOf(r)) !== group) return;
      let value = q.amount;
      if (q.mode === "day") {
        const d = rentalDays(r);
        if (!d) { noDays++; return; }
        value = q.amount * d;
      }
      list.push({ row: r.sheetRow, reservation: r.reservationNumber, value: round2(value) });
    });
    return { list, noDays };
  }

  router.post("/fill", wrap(async (req, res) => {
    const q = {
      brand: req.body.brand, group: req.body.group, from: req.body.from, to: req.body.to,
      mode: req.body.mode === "day" ? "day" : "booking", amount: Number(req.body.amount), currency: norm(req.body.currency).slice(0, 3),
    };
    if (!(q.amount > 0) || q.amount > 1e6) throw httpError(400, "Enter the price.");
    if (!/^[A-Z]{3}$/.test(q.currency)) throw httpError(400, "Enter the currency, e.g. EUR.");
    const reservations = await getReservations();
    const { list, noDays } = inZone(tz(req), () => candidates(reservations, q));
    const total = round2(list.reduce((s, c) => s + c.value, 0));
    if (req.body.dryRun) return res.json({ ok: true, count: list.length, total, noDays, currency: q.currency });
    if (!list.length) throw httpError(400, "No booking without a price matches.");
    if (list.length > MAX_FILL) throw httpError(400, `That is ${list.length} bookings: fill at most ${MAX_FILL} at a time (choose fewer months).`);

    // check every row in the sheet itself just before writing
    const raw = await loadRaw(true);
    const col = raw.headers.findIndex((h, i) => i >= 5 && /total.*price/i.test(h));
    const priceCol = col >= 0 ? col : raw.headers.findIndex((h, i) => i >= 5 && /price|amount|total/i.test(h) && !/extra|tax|prepaid|pre-paid|mileage|time\s*&|deposit|excess|cdw|insurance|fee|driver/i.test(h));
    if (priceCol < 0) throw httpError(400, 'The sheet has no "Total Price" column.');
    const byRow = new Map(raw.rows.map((x) => [x.row, x]));
    const batch = crypto.randomBytes(6).toString("hex");
    const at = new Date().toISOString();
    const writes = [];
    let skipped = 0;
    for (const c of list) {
      const x = byRow.get(c.row);
      if (!x || norm(x.values[0]) !== norm(c.reservation) || parsePrice(x.values[priceCol])) { skipped++; continue; }
      writes.push({ ...c, oldValue: x.values[priceCol], newValue: `${c.value.toFixed(2)} ${q.currency}` });
    }
    if (!writes.length) throw httpError(409, "The sheet changed: these bookings have a price now. Reload and try again.");
    // the list first, so a half-finished fill can still be undone
    await store.appendRows(FILLS_TAB, FILLS_HEADERS, writes.map((w) => ({ batch, row: w.row, reservation: w.reservation, oldValue: w.oldValue, newValue: w.newValue, at })));
    for (let i = 0; i < writes.length; i += 500) {
      await store.writeCells(writes.slice(i, i + 500).map((w) => ({ title: raw.title, row: w.row, col: priceCol, value: w.newValue })), "RAW");
    }
    const what = q.mode === "day" ? `${q.amount} ${q.currency} per rental day` : `${q.amount} ${q.currency} per booking`;
    await addHistory({
      id: batch, by: req.admin.email, action: "prices filled", ref: batch, field: raw.headers[priceCol],
      newValue: `${writes.length} bookings · ${what} · ${total.toLocaleString("en")} ${q.currency} in total`,
      note: [norm(q.brand) && norm(q.brand) !== "ALL" ? norm(q.brand) : "All brands", `${q.from || "first"} → ${q.to || "last"}`, q.group || null].filter(Boolean).join(" · "),
    });
    invalidateRaw();
    await changed();
    res.json({ ok: true, filled: writes.length, skipped, noDays, total: round2(writes.reduce((s, w) => s + w.value, 0)) });
  }));

  // undo a fill: put back the old value where the cell still holds ours
  registerUndo("prices filled", async (entry, { force }) => {
    const fills = (await store.readTab(FILLS_TAB, FILLS_HEADERS)).filter((f) => f.batch === entry.ref);
    if (!fills.length) throw httpError(409, "The list of filled cells is missing from the PriceFills tab.");
    const raw = await loadRaw(true);
    const col = raw.headers.indexOf(entry.field);
    if (col < 0) throw httpError(409, `The column "${entry.field}" is not in the sheet any more.`);
    const byRow = new Map(raw.rows.map((x) => [x.row, x]));
    const ok = fills.filter((f) => { const x = byRow.get(Number(f.row)); return x && norm(x.values[0]) === norm(f.reservation) && x.values[col] === f.newValue; });
    const changedSince = fills.length - ok.length;
    if (changedSince && !force) {
      throw httpError(409, `${changedSince} of these ${fills.length} prices changed since. Undo anyway? Those ${changedSince} are left as they are now.`);
    }
    for (let i = 0; i < ok.length; i += 500) {
      await store.writeCells(ok.slice(i, i + 500).map((f) => ({ title: raw.title, row: Number(f.row), col, value: f.oldValue })), "RAW");
    }
    invalidateRaw();
    await changed();
  });

  return router;
}

module.exports = { createRevenueRouter, activeAdjustments, loadAdjustments };
