// Admin data management: search, edit, add, hide/unhide reservation rows.
//
// - Edits are written to the real row of the reservations tab (the one n8n
//   fills). Before writing, the row's reservation number is checked, so a
//   row that moved is never overwritten by mistake.
// - "Hide" never deletes anything: the row is listed in a "Hidden" tab and
//   the public dashboard skips it. Unhide puts it back.
// - Every change is written to the History tab (who, when, old -> new) and
//   can be undone from there.
const express = require("express");
const store = require("./store");
const { requireAdmin, wrap, httpError } = require("./auth");
const { addHistory, readHistory, markUndone } = require("./history");

const HIDDEN_TAB = "Hidden";
const HIDDEN_HEADERS = ["row", "reservation", "hiddenAt", "hiddenBy", "reason", "unhiddenAt", "unhiddenBy"];
const MAX_COLS = 52; // A..AZ

// ── Hidden rows (applied to everything the public dashboard shows) ──
let hidden = { list: [], keys: new Set(), at: 0 };
const hideKey = (row, reservation) => `${row}|${String(reservation || "").trim().toUpperCase()}`;

async function loadHidden(force = false) {
  if (!force && Date.now() - hidden.at < 20e3) return hidden;
  try {
    const list = (await store.readTabIfExists(HIDDEN_TAB)).filter((h) => h.row && !h.unhiddenAt);
    hidden = { list, keys: new Set(list.map((h) => hideKey(h.row, h.reservation))), at: Date.now() };
  } catch (err) {
    console.error("Hidden tab:", err.message); // keep the previous list
    hidden.at = Date.now();
  }
  return hidden;
}

/** Drop hidden rows from what fetchSheetData returned. */
async function applyHidden(reservations) {
  const h = await loadHidden();
  if (!h.keys.size) return reservations;
  return reservations.filter((r) => !h.keys.has(hideKey(r.sheetRow, r.reservationNumber)));
}

// ── The reservations tab, raw ──────────────────────────
let raw = { at: 0, title: null, headers: [], rows: [] };
async function loadRaw(force = false) {
  if (!force && Date.now() - raw.at < 5e3) return raw;
  const title = await store.firstTabTitle();
  const values = await store.readRange(`${store.quote(title)}!A:${store.colLetter(MAX_COLS - 1)}`);
  const [head = [], ...rows] = values;
  const width = Math.max(head.length, ...rows.map((r) => r.length), 5);
  const headers = Array.from({ length: width }, (_, i) => String(head[i] || "").trim() || `Column ${store.colLetter(i)}`);
  raw = {
    at: Date.now(), title, headers,
    rows: rows.map((r, i) => ({ row: i + 2, values: headers.map((_, c) => (r[c] == null ? "" : String(r[c]))) })),
  };
  return raw;
}

const norm = (v) => String(v || "").toUpperCase().trim();

async function rowAt(rowNumber, expectReservation) {
  const r = await loadRaw(true);
  const row = r.rows.find((x) => x.row === rowNumber);
  if (!row) throw httpError(404, `Row ${rowNumber} does not exist in the sheet any more.`);
  if (expectReservation !== undefined && norm(row.values[0]) !== norm(expectReservation)) {
    throw httpError(409, `Row ${rowNumber} now holds reservation ${row.values[0] || "(empty)"}, not ${expectReservation}. The sheet changed; reload and try again.`);
  }
  return { ...r, current: row };
}

// Other admin modules (revenue, fleet) undo their own History entries
const undoHandlers = new Map(); // action -> async (entry, { by, force }) => void
function registerUndo(actions, fn) { [].concat(actions).forEach((a) => undoHandlers.set(a, fn)); }
const ROW_ACTIONS = ["edit", "hide", "unhide", "add"];

function createDataRouter({ onChange = () => {} } = {}) {
  const router = express.Router();
  router.use(requireAdmin);
  const changed = () => { raw.at = 0; hidden.at = 0; setTimeout(onChange, 50); };

  router.get("/rows", wrap(async (req, res) => {
    const [r, h] = await Promise.all([loadRaw(req.query.fresh === "1"), loadHidden()]);
    const q = norm(req.query.q);
    const brand = norm(req.query.brand);
    const status = norm(req.query.status);
    const show = String(req.query.show || "visible"); // visible | hidden | all
    const limit = Math.min(Math.max(parseInt(req.query.limit) || 50, 1), 200);
    const offset = Math.max(parseInt(req.query.offset) || 0, 0);
    const isCancel = (s) => /CANCEL/.test(norm(s));
    let list = r.rows
      .filter((x) => x.values.some((v) => v !== ""))
      .map((x) => ({ ...x, hidden: h.keys.has(hideKey(x.row, x.values[0])) }))
      .filter((x) => (show === "all" ? true : show === "hidden" ? x.hidden : !x.hidden))
      .filter((x) => !brand || brand === "ALL" || norm(x.values[1]) === brand || norm(x.values[2]) === brand)
      .filter((x) => !status || status === "ALL" || (status === "CANCELLED" ? isCancel(x.values[2]) || isCancel(x.values[1]) : norm(x.values[2]) === status || norm(x.values[1]) === status))
      .filter((x) => !q || x.values.some((v) => norm(v).includes(q)) || String(x.row) === q);
    list = list.sort((a, b) => b.row - a.row); // newest rows (bottom of the sheet) first
    res.json({
      tab: r.title, headers: r.headers, sheetTimeZone: require("./time").SHEET_TZ, total: list.length, hiddenCount: h.list.length,
      rows: list.slice(offset, offset + limit), offset, limit,
    });
  }));

  // Edit cells of one row: { reservation, changes: { "Header": "new value" } }
  router.patch("/rows/:row", wrap(async (req, res) => {
    const rowNumber = parseInt(req.params.row);
    if (!(rowNumber >= 2)) throw httpError(400, "Unknown row.");
    const changes = req.body.changes || {};
    const { title, headers, current } = await rowAt(rowNumber, req.body.reservation);
    const cells = [];
    const entries = [];
    for (const [header, value] of Object.entries(changes)) {
      const col = headers.indexOf(header);
      if (col < 0) throw httpError(400, `Unknown column "${header}".`);
      const next = String(value ?? "").slice(0, 2000);
      const prev = current.values[col];
      if (next === prev) continue;
      if (col === 0 && !next.trim()) throw httpError(400, "The reservation number cannot be empty.");
      cells.push({ title, row: rowNumber, col, value: next });
      entries.push({ by: req.admin.email, action: "edit", reservation: col === 0 ? prev : current.values[0], row: rowNumber, field: header, oldValue: prev, newValue: next });
    }
    if (!cells.length) return res.json({ ok: true, changed: 0 });
    await store.writeCells(cells, "RAW");
    await addHistory(entries);
    changed();
    res.json({ ok: true, changed: cells.length });
  }));

  // Add a reservation row: { values: { "Header": "value" } }
  router.post("/rows", wrap(async (req, res) => {
    const { title, headers } = await loadRaw(true);
    const values = req.body.values || {};
    const row = headers.map((h) => String(values[h] ?? "").slice(0, 2000));
    if (!row[0].trim()) throw httpError(400, "Enter the reservation number.");
    if (!row[1].trim() || !row[2].trim()) throw httpError(400, "Enter the brand and the status.");
    // positional append: never touches the header row n8n relies on
    const last = row.reduce((n, v, i) => (v !== "" ? i : n), 0);
    await store.appendValues(title, [row.slice(0, last + 1)]);
    const after = await loadRaw(true);
    const added = [...after.rows].reverse().find((x) => norm(x.values[0]) === norm(row[0]));
    await addHistory({
      by: req.admin.email, action: "add", reservation: row[0], row: added?.row || "",
      newValue: headers.map((h, i) => (row[i] ? `${h}: ${row[i]}` : null)).filter(Boolean).join(" · "),
    });
    changed();
    res.json({ ok: true, row: added?.row || null });
  }));

  async function setHidden(rowNumber, reservation, hide, by, reason = "") {
    const list = await store.readTab(HIDDEN_TAB, HIDDEN_HEADERS);
    const active = list.filter((h) => Number(h.row) === rowNumber && norm(h.reservation) === norm(reservation) && !h.unhiddenAt);
    if (hide && !active.length) {
      await store.appendRows(HIDDEN_TAB, HIDDEN_HEADERS, [{ row: rowNumber, reservation, hiddenAt: new Date().toISOString(), hiddenBy: by, reason }]);
    }
    if (!hide) {
      for (const h of active) await store.updateRow(HIDDEN_TAB, HIDDEN_HEADERS, h._row, { unhiddenAt: new Date().toISOString(), unhiddenBy: by }, h);
    }
  }

  router.post("/rows/:row/hide", wrap(async (req, res) => {
    const rowNumber = parseInt(req.params.row);
    const { current } = await rowAt(rowNumber, req.body.reservation);
    const hide = req.body.hidden !== false;
    const reason = String(req.body.reason || "").slice(0, 300);
    await setHidden(rowNumber, current.values[0], hide, req.admin.email, reason);
    await addHistory({ by: req.admin.email, action: hide ? "hide" : "unhide", reservation: current.values[0], row: rowNumber, note: reason });
    changed();
    res.json({ ok: true, hidden: hide });
  }));

  router.get("/history", wrap(async (req, res) => {
    const limit = Math.min(Math.max(parseInt(req.query.limit) || 100, 1), 500);
    const offset = Math.max(parseInt(req.query.offset) || 0, 0);
    const q = norm(req.query.q);
    const all = (await readHistory()).filter((e) => e.id && (!q || Object.values(e).some((v) => norm(v).includes(q))));
    res.json({
      total: all.length, offset, limit,
      entries: all.slice(offset, offset + limit).map(({ _row, ...e }) => ({ ...e, undoable: (ROW_ACTIONS.includes(e.action) || undoHandlers.has(e.action)) && !e.undoneAt })),
    });
  }));

  router.post("/history/:id/undo", wrap(async (req, res) => {
    const entry = (await readHistory()).find((e) => e.id === req.params.id);
    if (!entry) throw httpError(404, "This change is not in the history.");
    if (entry.undoneAt) throw httpError(409, `Already undone by ${entry.undoneBy}.`);
    const rowNumber = Number(entry.row);
    const by = req.admin.email;
    if (undoHandlers.has(entry.action)) {
      await undoHandlers.get(entry.action)(entry, { by, force: !!req.body?.force });
    } else if (entry.action === "edit") {
      const { title, headers, current } = await rowAt(rowNumber);
      const col = headers.indexOf(entry.field);
      if (col < 0) throw httpError(409, `The column "${entry.field}" is not in the sheet any more.`);
      if (current.values[col] !== entry.newValue && !req.body?.force) {
        throw Object.assign(httpError(409, `"${entry.field}" changed since (now "${current.values[col]}"). Undo anyway to put back "${entry.oldValue}"?`), { status: 409 });
      }
      await store.writeCells([{ title, row: rowNumber, col, value: entry.oldValue }], "RAW");
      await addHistory({ by, action: "undo edit", reservation: entry.reservation, row: rowNumber, field: entry.field, oldValue: current.values[col], newValue: entry.oldValue, note: `undo of ${entry.id}` });
    } else if (entry.action === "hide" || entry.action === "unhide" || entry.action === "add") {
      const { current } = await rowAt(rowNumber);
      if (entry.reservation && norm(current.values[0]) !== norm(entry.reservation)) {
        throw httpError(409, `Row ${rowNumber} now holds a different reservation; undo it by hand.`);
      }
      const hide = entry.action !== "hide"; // undo add -> hide the added row
      await setHidden(rowNumber, current.values[0], hide, by, entry.action === "add" ? "undo of an added row" : "");
      await addHistory({ by, action: hide ? "hide" : "unhide", reservation: current.values[0], row: rowNumber, note: `undo of ${entry.id}` });
    } else {
      throw httpError(400, "This change cannot be undone.");
    }
    await markUndone(entry, by);
    changed();
    res.json({ ok: true });
  }));

  return router;
}

module.exports = { createDataRouter, applyHidden, loadHidden, loadRaw, registerUndo, invalidateRaw: () => { raw.at = 0; } };
