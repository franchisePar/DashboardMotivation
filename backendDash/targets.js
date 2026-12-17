// Reservation targets per car category (ACRISS code) and brand, per month.
//
// Admins set them in Admin → Fleet → Targets; everyone sees target vs real
// bookings on the Fleet page. Kept in the "Targets" tab of the sheet as a
// log: a target set for a month applies to that month and every later month
// until a newer one is set. Undo (History) marks the line removed.
const crypto = require("crypto");
const express = require("express");
const store = require("./store");
const { requireAdmin, wrap, httpError } = require("./auth");
const { addHistory } = require("./history");
const { registerUndo } = require("./data");
const { isConfirmed } = require("./sheets");
const { detail } = require("./locations");
const { inZone, dayKey, todayKey, partsOf } = require("./time");
const { BRANDS } = require("./analytics");

const TAB = "Targets";
const HEADERS = ["id", "month", "brand", "code", "model", "target", "setAt", "setBy", "removedAt", "removedBy"];
const MONTH = /^\d{4}-\d{2}$/;
const CODE = /^[A-Z0-9]{2,8}$/;
const GROUP_RE = /car.*(group|class|category)|vehicle.*(group|class|category)|category|acriss|sipp/i;

// The fleet's categories, as sent by the agency (brand, model, ACRISS code)
const CATALOG_TEXT = `
UNITED|Kia Picanto|MCMR
UNITED|Hyundai i10|MDMR
UNITED|Kia Picanto Automatic|MCAR
UNITED|Hyundai i10 Automatic|MDAR
UNITED|Dacia Sandero|ECMR
UNITED|Fiat Punto|EDMR
UNITED|Dacia Sandero Diesel|EDMD
UNITED|Opel Corsa|ECMV
UNITED|Fiat Punto Automatic|ECAR
UNITED|Dacia Sandero Automatic|EDAR
UNITED|Dacia Logan Diesel|CCMD
UNITED|Dacia Logan|CCMR
UNITED|Dacia Logan Automatic|CCAR
UNITED|Dacia Logan Automatic|CCAV
UNITED|Peugeot Partner|CWMR
UNITED|Dacia Dokker|IWMR
UNITED|Citroën C-Elysée|ICMR
UNITED|Fiat Tipo|IDMR
UNITED|Peugeot 301 Diesel|IDMD
UNITED|Hyundai Accent Diesel|ICMD
UNITED|Dacia Duster|IFMR
UNITED|Dacia Duster Diesel|SFMD
UNITED|Dacia Lodgy|IVMR
UNITED|Kia Carens|SWMR
UNITED|Dacia Duster Automatic|IFAR
UNITED|Dacia Duster Diesel Automatic|SFAD
UNITED|Audi A4 Automatic Diesel|SDAD
UNITED|Kia Carens Automatic|IVAR
UNITED|Chevrolet Captiva|FFAR
UNITED|Skoda Kodiaq Diesel|FFAD
UNITED|Kia Sorento|PFAR
UNITED|Mercedes-Benz E-Class|LDAR
UNITED|BMW 5 Series|PDAR
UNITED||FVMR
UNITED||LVMR
UNITED||PVMR
UNITED||LVAD
MOVIS|Kia Picanto|MCMR
MOVIS|Hyundai i10|MDMR
MOVIS|Toyota Aygo|MDMV
MOVIS|Kia Picanto Automatic|MCAV
MOVIS|Hyundai i10 Automatic|MDAV
MOVIS|Dacia Sandero|ECMR
MOVIS|Fiat Punto|EDMR
MOVIS|Dacia Sandero Diesel|EDMD
MOVIS|Opel Corsa|ECMV
MOVIS|Fiat Punto Automatic|ECAV
MOVIS|Dacia Sandero Automatic|EDAV
MOVIS|Dacia Logan Diesel|CCMD
MOVIS|Dacia Logan|CCMV
MOVIS|Dacia Logan Automatic|CCAR
MOVIS|Dacia Logan Automatic|CCAV
MOVIS|Peugeot Partner|CWMR
MOVIS|Dacia Dokker|IWMR
MOVIS|Dacia Dokker|IWMV
MOVIS|Citroën C-Elysée|ICMV
MOVIS|Fiat Tipo|IDMV
MOVIS|Peugeot 301 Diesel|IDMD
MOVIS|Hyundai Accent Diesel|ICMD
MOVIS|Dacia Duster|IFMV
MOVIS|Dacia Duster Diesel|SFMD
MOVIS|Dacia Lodgy|IVMV
MOVIS|Kia Carens|SWMR
MOVIS|Dacia Duster Automatic|IFAV
MOVIS|Dacia Duster Diesel Automatic|SFAD
MOVIS|Audi A4 Automatic Diesel|FDAD
MOVIS|Kia Carens Automatic|PFAR
MOVIS|Chevrolet Captiva|FFAV
MOVIS|Skoda Kodiaq Diesel|PFAD
MOVIS|Kia Sorento|FFAR
MOVIS|Renault Trafic|FVMD
MOVIS|Ford Tourneo Custom|LVMR
MOVIS||PVMR
DRIVO|Kia Picanto|MCMR
DRIVO|Suzuki Celerio|MDMV
DRIVO|Hyundai i10|MDMR
DRIVO|Kia Picanto Automatic|MCAR
DRIVO|Hyundai i10 Automatic|MDAR
DRIVO|Dacia Sandero|ECMR
DRIVO|Fiat Punto|EDMR
DRIVO|Dacia Sandero Diesel|ECMD
DRIVO|Toyota Yaris Diesel|EDMD
DRIVO|Opel Corsa|ECMV
DRIVO|Suzuki Swift|EDMV
DRIVO|Dacia Sandero Automatic|ECAR
DRIVO|Fiat Punto Automatic|EDAR
DRIVO|Dacia Logan|CCMR
DRIVO|Dacia Logan Diesel|CCMD
DRIVO|Dacia Logan Automatic|CCAR
DRIVO|Dacia Logan Automatic|CCAV
DRIVO|Citroën C-Elysée|ICMR
DRIVO|Fiat Tipo|IDMR
DRIVO|Peugeot 301 Diesel|IDMD
DRIVO|Dacia Duster|IFMR
DRIVO|Dacia Duster Automatic Diesel|IFAD
DRIVO|Hyundai Tucson Automatic Diesel|SFAD
DRIVO|Dacia Duster Diesel|SFMD
DRIVO|Kia Sorento Automatic|FFAR
DRIVO|Skoda Kodiaq Automatic Diesel|FFAD
DRIVO|Dacia Dokker Diesel|IWMD
DRIVO|Renault Kangoo|IWMR
DRIVO|Dacia Lodgy|SWMR
DRIVO|Kia Carens|IVMR
DRIVO|Hyundai Staria Automatic Diesel|LVAD
DRIVO|Fiat Talento Automatic|LVAR
DRIVO|Renault Trafic Diesel|FVMD
DRIVO|Peugeot Traveller Diesel|PVMR
`;
const CATALOG = (() => {
  const out = Object.fromEntries(BRANDS.map((b) => [b, []]));
  CATALOG_TEXT.trim().split("\n").forEach((l) => {
    const [brand, model, code] = l.split("|");
    const list = out[brand];
    const e = list.find((x) => x.code === code);
    if (e) { if (model && !e.models.includes(model)) e.models.push(model); } else list.push({ code, models: model ? [model] : [] });
  });
  return out;
})();

const norm = (v) => String(v || "").toUpperCase().trim();
const clean = (v, n = 120) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
const monthOf = (key) => key.slice(0, 7);
function addMonths(m, n) {
  const [y, mo] = m.split("-").map(Number);
  const d = new Date(Date.UTC(y, mo - 1 + n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}
const daysIn = (m) => { const [y, mo] = m.split("-").map(Number); return new Date(Date.UTC(y, mo, 0)).getUTCDate(); };

// ── Reading (cached; the public page polls it) ───────────
let cache = { list: null, at: 0 };
async function loadTargets(force = false) {
  if (!force && cache.list && Date.now() - cache.at < 15e3) return cache.list;
  const rows = await store.readTabIfExists(TAB);
  cache = { at: Date.now(), list: rows.filter((r) => r.id && !r.removedAt && MONTH.test(r.month) && r.code) };
  return cache.list;
}

/** Target lines that apply to month m: the newest line per brand+code with month ≤ m. */
function effectiveTargets(list, m) {
  const best = new Map();
  list.forEach((r) => {
    if (r.month > m) return;
    const k = `${norm(r.brand)}|${norm(r.code)}`;
    const cur = best.get(k);
    if (!cur || r.month > cur.month || (r.month === cur.month && String(r.setAt) > String(cur.setAt))) best.set(k, r);
  });
  return best;
}

/** Category code of a booking: the ACRISS code in its car-group cell, else the whole cell. */
function codeOf(r, known) {
  const g = detail(r, GROUP_RE);
  if (!g) return null;
  const s = norm(g);
  if (known.has(s)) return s;
  const tokens = s.split(/[^A-Z0-9]+/).filter(Boolean);
  return tokens.find((t) => known.has(t)) || tokens.find((t) => /^[A-Z]{4}$/.test(t)) || s;
}

/** Confirmed bookings received in month m (viewer's zone), by brand and code. */
function countMonth(reservations, m, known) {
  const out = Object.fromEntries(BRANDS.map((b) => [b, { total: 0, byCode: {}, noGroup: 0 }]));
  (reservations || []).forEach((r) => {
    if (!isConfirmed(r.status) || !r.receivedAtDate || !out[r.brand]) return;
    if (monthOf(dayKey(r.receivedAtDate)) !== m) return;
    const b = out[r.brand];
    b.total++;
    const c = codeOf(r, known);
    if (!c) { b.noGroup++; return; }
    b.byCode[c] = (b.byCode[c] || 0) + 1;
  });
  return out;
}

/** Everything the Fleet page and the admin Targets section show for one month. */
function queryTargets(reservations, list, params = {}) {
  const today = todayKey();
  const current = monthOf(today);
  const m = MONTH.test(params.month || "") ? params.month : current;
  const prevM = addMonths(m, -1);
  const eff = effectiveTargets(list, m);
  const known = new Set();
  BRANDS.forEach((b) => CATALOG[b].forEach((c) => known.add(c.code)));
  list.forEach((r) => known.add(norm(r.code)));
  const now = countMonth(reservations, m, known);
  const prev = countMonth(reservations, prevM, known);

  // share of the month gone by (for "on track"): 1 for past months, 0 for future ones
  const dim = daysIn(m);
  let elapsed = 1;
  if (m === current) { const p = partsOf(new Date()); elapsed = Math.min(1, (Number(today.slice(8)) - 1 + (p.hour + p.minute / 60) / 24) / dim); }
  else if (m > current) elapsed = 0;

  const brands = BRANDS.map((brand) => {
    const cats = CATALOG[brand].map((c) => ({ code: c.code, model: c.models.join(" / "), builtIn: true }));
    // categories added by an admin (any month)
    list.forEach((r) => {
      if (norm(r.brand) !== brand) return;
      const code = norm(r.code);
      const e = cats.find((c) => c.code === code);
      if (!e) cats.push({ code, model: clean(r.model), builtIn: false });
      else if (!e.model && r.model) e.model = clean(r.model);
    });
    const rows = cats.map((c) => {
      const t = eff.get(`${brand}|${c.code}`);
      const target = t ? Math.max(0, Number(t.target) || 0) : null;
      return {
        ...c,
        target,
        targetFrom: t ? t.month : null,
        setBy: t ? t.setBy : null,
        actual: now[brand].byCode[c.code] || 0,
        lastMonth: prev[brand].byCode[c.code] || 0,
      };
    });
    const inCatalog = new Set(cats.map((c) => c.code));
    const other = Object.entries(now[brand].byCode).filter(([k]) => !inCatalog.has(k)).map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count);
    const withTarget = rows.filter((r) => r.target);
    return {
      brand,
      rows,
      target: withTarget.reduce((s, r) => s + r.target, 0),
      actualOnTargets: withTarget.reduce((s, r) => s + r.actual, 0),
      bookings: now[brand].total,
      lastMonthBookings: prev[brand].total,
      noGroup: now[brand].noGroup,
      other,
    };
  });

  return { month: m, currentMonth: current, prevMonth: prevM, daysInMonth: dim, elapsed: Math.round(elapsed * 1000) / 1000, brands };
}

function createTargetRouters({ io, getReservations }) {
  const changed = () => { cache.at = 0; io?.emit("fleet_changed", { at: Date.now(), what: "targets" }); };

  // public: GET /api/targets?month=YYYY-MM
  const publicRouter = express.Router();
  publicRouter.get("/", wrap(async (req, res) => {
    const list = await loadTargets();
    let reservations = [];
    try { reservations = await getReservations(); } catch { /* targets still show */ }
    res.json(inZone(req.query.tz, () => queryTargets(reservations, list, req.query)));
  }));

  // admin: /api/admin/targets
  const router = express.Router();
  router.use(requireAdmin);

  router.get("/", wrap(async (req, res) => {
    const list = await loadTargets(req.query.fresh === "1");
    let reservations = [];
    try { reservations = await getReservations(); } catch { /* targets still show */ }
    res.json(inZone(req.query.tz, () => queryTargets(reservations, list, req.query)));
  }));

  // { month, items: [{ brand, code, model?, target }] } — target "" clears it (0)
  router.put("/", wrap(async (req, res) => {
    const month = String(req.body.month || "");
    if (!MONTH.test(month)) throw httpError(400, "Choose a month.");
    const items = Array.isArray(req.body.items) ? req.body.items : [];
    if (!items.length) throw httpError(400, "Nothing to save.");
    if (items.length > 500) throw httpError(400, "Save at most 500 targets at a time.");
    const list = await loadTargets(true);
    const eff = effectiveTargets(list, month);
    const at = new Date().toISOString();
    const lines = []; const hist = [];
    for (const it of items) {
      const brand = BRANDS.find((b) => norm(it.brand).includes(b));
      if (!brand) throw httpError(400, `Brand "${it.brand || ""}" must be United, Movis or Drivo.`);
      const code = norm(it.code).replace(/\s+/g, "");
      if (!CODE.test(code)) throw httpError(400, `Category "${it.code || ""}" should be a code like CDMR (letters and digits).`);
      const raw = String(it.target ?? "").trim();
      const n = raw === "" ? 0 : Number(raw.replace(",", "."));
      if (!Number.isFinite(n) || n < 0 || n > 100000 || Math.round(n) !== n) throw httpError(400, `Target for ${brand} ${code} must be a whole number (0 or more).`);
      const old = eff.get(`${brand}|${code}`);
      const oldVal = old ? String(Number(old.target) || 0) : "";
      const model = clean(it.model);
      if (old && oldVal === String(n) && !(model && model !== clean(old.model))) continue;
      if (!old && n === 0 && !it.add) continue;
      const line = { id: crypto.randomBytes(6).toString("hex"), month, brand, code, model, target: String(n), setAt: at, setBy: req.admin.email };
      lines.push(line);
      hist.push({ by: req.admin.email, action: "target set", ref: line.id, reservation: `${brand} ${code}`, field: `from ${month}`, oldValue: oldVal, newValue: String(n), note: model });
    }
    if (!lines.length) return res.json({ ok: true, saved: 0 });
    await store.appendRows(TAB, HEADERS, lines);
    await addHistory(hist);
    changed();
    res.json({ ok: true, saved: lines.length });
  }));

  // History → Undo: the line stops counting; the target before it applies again
  registerUndo("target set", async (entry, { by }) => {
    const rows = await store.readTab(TAB, HEADERS);
    const r = rows.find((x) => x.id === entry.ref);
    if (!r) throw httpError(404, "This target is not in the Targets tab any more.");
    if (!r.removedAt) await store.updateRow(TAB, HEADERS, r._row, { removedAt: new Date().toISOString(), removedBy: by }, r);
    changed();
  });

  return { publicRouter, adminRouter: router };
}

module.exports = { createTargetRouters, queryTargets, effectiveTargets, CATALOG, codeOf };
