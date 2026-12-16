// Fleet: the list of cars, kept in the "Fleet" tab of the Google Sheet.
// Admins add, edit, remove (soft: removedAt) and import cars from Admin →
// Fleet; everyone with the dashboard link sees the Fleet page.
const crypto = require("crypto");
const express = require("express");
const store = require("./store");
const { requireAdmin, wrap, httpError } = require("./auth");
const { addHistory } = require("./history");
const { registerUndo } = require("./data");
const { parseDate, isConfirmed } = require("./sheets");
const { detail, PICKUP_DATE, DROPOFF_DATE } = require("./locations");
const { BRANDS } = require("./analytics");

const TAB = "Fleet";
const HEADERS = ["id", "plate", "brand", "model", "group", "station", "status", "mileage", "year", "notes", "createdAt", "createdBy", "updatedAt", "updatedBy", "removedAt", "removedBy"];
const FIELDS = ["plate", "brand", "model", "group", "station", "status", "mileage", "year", "notes"];
const STATUSES = ["Available", "Rented", "Maintenance", "Out of service"];

const norm = (v) => String(v || "").toUpperCase().trim();
const clean = (v, n = 120) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
const plateKey = (p) => norm(p).replace(/[^A-Z0-9]/g, "");

function normStatus(v) {
  const s = String(v || "").toLowerCase().trim();
  if (!s) return "Available";
  if (/out|sold|vendu|hs|unavail|indispo|stolen|accident|immobil/.test(s)) return "Out of service";
  if (/maint|repair|garage|service|répar|repar|entretien|revision/.test(s)) return "Maintenance";
  if (/rent|lou|on.?hire|hire|booked|busy|occup/.test(s)) return "Rented";
  if (/avail|dispo|free|libre|ready|park/.test(s)) return "Available";
  return STATUSES.find((x) => x.toLowerCase() === s) || null;
}
function normBrand(v) {
  const s = norm(v);
  return BRANDS.find((b) => s.includes(b)) || null;
}

/** Validates and normalises a car; throws a 400 with the reason. */
function checkCar(input, { partial = false } = {}) {
  const car = {};
  for (const f of FIELDS) {
    if (partial && input[f] === undefined) continue;
    car[f] = clean(input[f], f === "notes" ? 500 : 120);
  }
  if (!partial || car.plate !== undefined) {
    if (!car.plate) throw httpError(400, "Enter the plate number.");
    car.plate = car.plate.toUpperCase();
  }
  if (!partial || car.brand !== undefined) {
    const b = normBrand(car.brand);
    if (!b) throw httpError(400, `Brand "${car.brand || ""}" must be United, Movis or Drivo.`);
    car.brand = b;
  }
  if (!partial || car.status !== undefined) {
    const s = normStatus(car.status);
    if (!s) throw httpError(400, `Unknown status "${car.status}". Use ${STATUSES.join(", ")}.`);
    car.status = s;
  }
  if (car.mileage !== undefined && car.mileage !== "") {
    const n = parseInt(String(car.mileage).replace(/[^\d]/g, ""), 10);
    car.mileage = isFinite(n) ? String(n) : "";
  }
  if (car.year !== undefined && car.year !== "") {
    const y = parseInt(car.year, 10);
    if (!(y >= 1990 && y <= 2100)) throw httpError(400, `Year "${car.year}" is not valid.`);
    car.year = String(y);
  }
  return car;
}

// ── Reading (cached; the public page polls it) ───────────
let cache = { list: null, at: 0 };
async function loadFleet(force = false) {
  if (!force && cache.list && Date.now() - cache.at < 15e3) return cache.list;
  const rows = await store.readTabIfExists(TAB);
  cache = { at: Date.now(), list: rows.filter((r) => r.id) };
  return cache.list;
}
const activeCars = (list) => list.filter((c) => !c.removedAt);
const publicCar = (c) => ({
  id: c.id, plate: c.plate, brand: normBrand(c.brand) || norm(c.brand), model: c.model, group: c.group, station: c.station,
  status: normStatus(c.status) || "Available", mileage: c.mileage ? Number(c.mileage) : null, year: c.year ? Number(c.year) : null,
  notes: c.notes, updatedAt: c.updatedAt || c.createdAt,
});

// Bookings with a car out right now (pick-up passed, drop-off not yet)
function onRentNow(reservations, now = new Date()) {
  const out = { total: 0, byBrand: Object.fromEntries(BRANDS.map((b) => [b, 0])), byGroup: {} };
  (reservations || []).forEach((r) => {
    if (!isConfirmed(r.status)) return;
    const p = parseDate(detail(r, PICKUP_DATE));
    const d = parseDate(detail(r, DROPOFF_DATE));
    if (!p || !d || p > now || d < now) return;
    out.total++;
    if (out.byBrand[r.brand] !== undefined) out.byBrand[r.brand]++;
    const g = detail(r, /car.*(group|class|category)|vehicle.*(group|class|category)|category/i);
    if (g) { const k = norm(g); out.byGroup[k] = (out.byGroup[k] || 0) + 1; }
  });
  return out;
}

function summarize(cars, reservations) {
  const empty = () => ({ total: 0, Available: 0, Rented: 0, Maintenance: 0, "Out of service": 0 });
  const add = (map, key, label, c) => {
    const e = map.get(key) || { key, name: label, ...empty() };
    e.total++; e[c.status]++;
    map.set(key, e);
  };
  const all = empty();
  const byBrand = new Map(BRANDS.map((b) => [b, { key: b, name: b, ...empty() }]));
  const byGroup = new Map();
  const byStation = new Map();
  cars.forEach((c) => {
    all.total++; all[c.status]++;
    add(byBrand, c.brand, c.brand, c);
    add(byGroup, norm(c.group) || "—", c.group || "No group", c);
    add(byStation, norm(c.station) || "—", c.station || "No station", c);
  });
  const usable = all.total - all["Out of service"];
  const rent = onRentNow(reservations);
  const groups = [...byGroup.values()].map((g) => ({ ...g, bookingsOnRent: rent.byGroup[g.key] || 0 })).sort((a, b) => b.total - a.total);
  const util = (e) => { const u = e.total - e["Out of service"]; return u ? Math.round((e.Rented / u) * 1000) / 10 : null; };
  return {
    ...all,
    utilisation: usable ? Math.round((all.Rented / usable) * 1000) / 10 : null,
    byBrand: [...byBrand.values()].map((b) => ({ ...b, utilisation: util(b), bookingsOnRent: rent.byBrand[b.key] || 0 })),
    byGroup: groups.map((g) => ({ ...g, utilisation: util(g) })),
    byStation: [...byStation.values()].map((s) => ({ ...s, utilisation: util(s) })).sort((a, b) => b.total - a.total),
    bookingsOnRent: rent.total,
  };
}

// ── Import: pasted from Excel / Google Sheets (tabs) or CSV ──
const SYNONYMS = {
  plate: /plate|immat|matric|registr|license|licence|reg\.?\s*no|^reg$|number/i,
  brand: /brand|marque|company|société|societe|agency brand/i,
  model: /model|modèle|modele|vehicle|véhicule|vehicule|car$|make/i,
  group: /group|groupe|categ|class|acriss|sipp|type/i,
  station: /station|agenc|branch|location|city|ville|site/i,
  status: /status|statut|état|etat|state|dispo/i,
  mileage: /mileage|km|kilom|odometer|odo/i,
  year: /year|année|annee|^an$/i,
  notes: /note|remark|comment|observ/i,
};
function parseImport(text) {
  const lines = String(text || "").split(/\r?\n/).filter((l) => l.trim());
  if (!lines.length) throw httpError(400, "Paste at least one car.");
  const sep = lines[0].includes("\t") ? "\t" : lines[0].includes(";") ? ";" : ",";
  const split = (l) => {
    if (sep === "\t") return l.split("\t").map((x) => x.trim());
    const out = []; let cur = ""; let q = false;
    for (const ch of l) {
      if (ch === '"') q = !q;
      else if (ch === sep && !q) { out.push(cur.trim()); cur = ""; }
      else cur += ch;
    }
    out.push(cur.trim());
    return out;
  };
  let cols = ["plate", "brand", "model", "group", "station", "status", "mileage", "year", "notes"];
  const first = split(lines[0]);
  const fold = (h) => h.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const mapped = first.map((h) => Object.keys(SYNONYMS).find((f) => SYNONYMS[f].test(fold(h))) || null);
  const isHeader = mapped.filter(Boolean).length >= 2 && !first.some((v) => normBrand(v) && !/brand|marque/i.test(v));
  if (isHeader) cols = mapped;
  const rows = (isHeader ? lines.slice(1) : lines).map((l, i) => {
    const v = split(l);
    const car = {};
    cols.forEach((f, c) => { if (f && v[c] !== undefined && car[f] === undefined) car[f] = v[c]; });
    return { line: i + (isHeader ? 2 : 1), car };
  });
  return { rows, columns: cols.filter(Boolean), header: isHeader };
}

function createFleetRouters({ io, getReservations }) {
  // public: GET /api/fleet
  const publicRouter = express.Router();
  publicRouter.get("/", wrap(async (req, res) => {
    const cars = activeCars(await loadFleet()).map(publicCar);
    let reservations = [];
    try { reservations = await getReservations(); } catch { /* the fleet still shows */ }
    res.json({ cars, summary: summarize(cars, reservations), statuses: STATUSES, updatedAt: cars.reduce((m, c) => (c.updatedAt > m ? c.updatedAt : m), "") });
  }));

  // admin: /api/admin/fleet
  const router = express.Router();
  router.use(requireAdmin);
  const changed = () => { cache.at = 0; io?.emit("fleet_changed", { at: Date.now() }); };
  const now = () => new Date().toISOString();

  router.get("/", wrap(async (req, res) => {
    const list = await loadFleet(req.query.fresh === "1");
    res.json({
      cars: list.map(({ _row, ...c }) => ({ ...publicCar(c), removedAt: c.removedAt, removedBy: c.removedBy, createdBy: c.createdBy, updatedBy: c.updatedBy })),
      statuses: STATUSES, brands: BRANDS,
    });
  }));

  async function findCar(id) {
    const rows = await store.readTab(TAB, HEADERS);
    const car = rows.find((r) => r.id === id);
    if (!car) throw httpError(404, "This car is not in the Fleet tab any more.");
    return { rows, car };
  }
  const plateTaken = (rows, plate, exceptId) => rows.some((r) => !r.removedAt && r.id !== exceptId && plateKey(r.plate) === plateKey(plate));

  router.post("/", wrap(async (req, res) => {
    const car = checkCar(req.body.car || {});
    const rows = await store.readTab(TAB, HEADERS);
    if (plateTaken(rows, car.plate)) throw httpError(409, `A car with plate ${car.plate} is already in the fleet.`);
    const c = { id: crypto.randomBytes(6).toString("hex"), ...car, createdAt: now(), createdBy: req.admin.email };
    await store.appendRows(TAB, HEADERS, [c]);
    await addHistory({ by: req.admin.email, action: "car added", ref: c.id, reservation: c.plate, newValue: [c.brand, c.model, c.group, c.station, c.status].filter(Boolean).join(" · ") });
    changed();
    res.json({ ok: true, car: publicCar(c) });
  }));

  router.patch("/:id", wrap(async (req, res) => {
    const changes = checkCar(req.body.changes || {}, { partial: true });
    const { rows, car } = await findCar(req.params.id);
    if (car.removedAt) throw httpError(409, "This car was removed. Restore it first.");
    if (changes.plate && plateTaken(rows, changes.plate, car.id)) throw httpError(409, `A car with plate ${changes.plate} is already in the fleet.`);
    const diff = Object.entries(changes).filter(([f, v]) => String(car[f] ?? "") !== v);
    if (!diff.length) return res.json({ ok: true, changed: 0 });
    await store.updateRow(TAB, HEADERS, car._row, { ...Object.fromEntries(diff), updatedAt: now(), updatedBy: req.admin.email }, car);
    await addHistory(diff.map(([f, v]) => ({ by: req.admin.email, action: "car edited", ref: car.id, reservation: changes.plate || car.plate, field: f, oldValue: car[f], newValue: v })));
    changed();
    res.json({ ok: true, changed: diff.length });
  }));

  async function setRemoved(id, removed, by) {
    const { rows, car } = await findCar(id);
    if (!removed && plateTaken(rows, car.plate, car.id)) throw httpError(409, `Another car with plate ${car.plate} is in the fleet now.`);
    await store.updateRow(TAB, HEADERS, car._row, removed ? { removedAt: now(), removedBy: by } : { removedAt: "", removedBy: "", updatedAt: now(), updatedBy: by }, car);
    return car;
  }
  router.delete("/:id", wrap(async (req, res) => {
    const car = await setRemoved(req.params.id, true, req.admin.email);
    await addHistory({ by: req.admin.email, action: "car removed", ref: car.id, reservation: car.plate, note: String(req.body?.reason || "").slice(0, 300) });
    changed();
    res.json({ ok: true });
  }));
  router.post("/:id/restore", wrap(async (req, res) => {
    const car = await setRemoved(req.params.id, false, req.admin.email);
    await addHistory({ by: req.admin.email, action: "car restored", ref: car.id, reservation: car.plate });
    changed();
    res.json({ ok: true });
  }));

  // { text, dryRun } -> preview or add many cars at once
  router.post("/import", wrap(async (req, res) => {
    const { rows: parsed, columns, header } = parseImport(req.body.text);
    if (parsed.length > 2000) throw httpError(400, "Import at most 2000 cars at a time.");
    const existing = await store.readTab(TAB, HEADERS);
    const seen = new Set(existing.filter((r) => !r.removedAt).map((r) => plateKey(r.plate)));
    const ok = []; const problems = [];
    for (const { line, car } of parsed) {
      try {
        const c = checkCar(car);
        if (seen.has(plateKey(c.plate))) throw new Error(`plate ${c.plate} is already in the fleet`);
        seen.add(plateKey(c.plate));
        ok.push(c);
      } catch (err) { problems.push({ line, error: err.message.replace(/\.$/, "") }); }
    }
    if (req.body.dryRun) return res.json({ ok: true, columns, header, cars: ok.slice(0, 200), count: ok.length, problems });
    if (!ok.length) throw httpError(400, "No car can be added: fix the lines listed.");
    const at = now();
    const batch = crypto.randomBytes(6).toString("hex");
    const cars = ok.map((c) => ({ id: crypto.randomBytes(6).toString("hex"), ...c, createdAt: at, createdBy: req.admin.email, notes: c.notes }));
    await store.appendRows(TAB, HEADERS, cars);
    await addHistory({ id: batch, by: req.admin.email, action: "cars imported", ref: cars.map((c) => c.id).join(","), newValue: `${cars.length} cars`, note: problems.length ? `${problems.length} lines skipped` : "" });
    changed();
    res.json({ ok: true, added: cars.length, problems });
  }));

  // History → Undo
  registerUndo("car added", async (entry, { by }) => { await setRemoved(entry.ref, true, by); changed(); });
  registerUndo("car removed", async (entry, { by }) => { await setRemoved(entry.ref, false, by); changed(); });
  registerUndo("car restored", async (entry, { by }) => { await setRemoved(entry.ref, true, by); changed(); });
  registerUndo("car edited", async (entry, { by, force }) => {
    const { car } = await findCar(entry.ref);
    const f = entry.field;
    if (String(car[f] ?? "") !== entry.newValue && !force) throw httpError(409, `"${f}" changed since (now "${car[f]}"). Undo anyway to put back "${entry.oldValue}"?`);
    await store.updateRow(TAB, HEADERS, car._row, { [f]: entry.oldValue, updatedAt: now(), updatedBy: by }, car);
    changed();
  });
  registerUndo("cars imported", async (entry, { by }) => {
    const ids = new Set(String(entry.ref).split(",").filter(Boolean));
    const rows = await store.readTab(TAB, HEADERS);
    const list = rows.filter((r) => ids.has(r.id) && !r.removedAt).map((r) => ({ row: r._row, obj: { ...r, removedAt: now(), removedBy: by } }));
    await store.updateRows(TAB, HEADERS, list);
    changed();
  });

  return { publicRouter, adminRouter: router };
}

module.exports = { createFleetRouters, parseImport, normStatus, summarize, STATUSES, loadFleet, publicCar, activeCars };
