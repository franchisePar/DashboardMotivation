// Groups reservations by pick-up location (airport / station) and places
// each location on the map using the OurAirports public-domain dataset
// (data/airports.json: IATA → [name, city, ISO country, lat, lng, size rank]).
const AIRPORTS = require("./data/airports.json");

const norm = (v) => String(v || "").toUpperCase().trim();
const fold = (v) =>
  String(v || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

// city name → main airport code (the 6th field ranks airports: large and
// scheduled-service airports win over small ones in the same city)
const CITY_INDEX = (() => {
  const idx = {};
  const best = {};
  for (const [code, [, city, , , , rank = 0]] of Object.entries(AIRPORTS)) {
    if (!city) continue;
    for (const part of String(city).split(/[\/(),]/)) {
      const key = fold(part);
      if (key.length >= 3 && (best[key] === undefined || rank > best[key])) {
        idx[key] = code;
        best[key] = rank;
      }
    }
  }
  // spellings used by brokers that differ from the dataset
  Object.assign(idx, {
    marrakech: "RAK", marrakesh: "RAK", casablanca: "CMN", agadir: "AGA",
    tangier: "TNG", tanger: "TNG", fes: "FEZ", fez: "FEZ", rabat: "RBA",
    oujda: "OUD", nador: "NDR", essaouira: "ESU", ouarzazate: "OZZ",
    funchal: "FNC", madeira: "FNC", "ponta delgada": "PDL", azores: "PDL",
    malta: "MLA", valletta: "MLA", luqa: "MLA", corfu: "CFU", kerkyra: "CFU",
    antalya: "AYT", izmir: "ADB", kayseri: "ASR", burgas: "BOJ", varna: "VAR",
    sofia: "SOF", larnaca: "LCA", paphos: "PFO", orlando: "MCO", houston: "IAH",
    miami: "MIA", "punta cana": "PUJ", "santo domingo": "SDQ", tirana: "TIA",
    podgorica: "TGD", tivat: "TIV", sarajevo: "SJJ", providenciales: "PLS",
    "sint maarten": "SXM", "st maarten": "SXM", antigua: "ANU",
    mauritius: "MRU", kingston: "KIN", "montego bay": "MBJ",
  });
  return idx;
})();

const AIRPORT_WORD = /\b(airport|aeroport|aeropuerto|aeroporto|flughafen|apt|intl|international|terminal)\b/i;

function cleanName(raw) {
  return String(raw || "")
    .replace(/^\s*(name|location|station|branch|office|desk)\s*[:\-]\s*/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

const resolveCache = new Map();

/**
 * "Marrakech Airport (RAK)" → { key:"RAK", code:"RAK", name:"Marrakech Airport", lat, lng, ... }
 * Returns null for an empty value.
 */
function resolveLocation(raw) {
  const cleaned = cleanName(raw);
  if (!cleaned) return null;
  if (resolveCache.has(cleaned)) return resolveCache.get(cleaned);

  let code = null;
  let approximate = false;

  // 1. explicit code in brackets: "(RAK)"
  for (const m of cleaned.matchAll(/\(([A-Za-z]{3})\)/g)) {
    if (AIRPORTS[m[1].toUpperCase()]) { code = m[1].toUpperCase(); break; }
  }
  // 2. a bare code: "RAK" alone, or "RAK Airport" / "Airport RAK - Terminal 1"
  if (!code) {
    const bare = cleaned.match(/^([A-Z]{3})$/) ? [cleaned] : null;
    const words = bare || (AIRPORT_WORD.test(cleaned) ? cleaned.match(/\b[A-Z]{3}\b/g) || [] : []);
    code = words.find((w) => AIRPORTS[w]) || null;
  }
  // 3. a city name (longest match first): "Marrakech Airport", "Agadir downtown"
  if (!code) {
    const tokens = fold(cleaned).split(" ");
    outer: for (let n = Math.min(3, tokens.length); n >= 1; n--) {
      for (let i = 0; i + n <= tokens.length; i++) {
        const hit = CITY_INDEX[tokens.slice(i, i + n).join(" ")];
        if (hit) { code = hit; break outer; }
      }
    }
    // a city match on a non-airport place (city office, hotel delivery)
    // is placed on the city's airport: mark it approximate
    if (code && !AIRPORT_WORD.test(cleaned)) approximate = true;
  }

  const name = cleaned.replace(/\s*\(([A-Za-z]{3})\)\s*/g, " ").replace(/\s+/g, " ").trim() || cleaned;
  let result;
  if (code) {
    const [airportName, city, iso, lat, lng] = AIRPORTS[code];
    result = {
      // approximate places keep their own entry; real airports group by code
      key: approximate ? `${code}:${fold(name)}` : code,
      code, name, airportName, city, countryCode: iso.toLowerCase(), lat, lng, approximate,
    };
  } else {
    result = { key: `NAME:${fold(name)}`, code: null, name, airportName: null, city: null, countryCode: null, lat: null, lng: null, approximate: false };
  }
  if (resolveCache.size > 5000) resolveCache.clear();
  resolveCache.set(cleaned, result);
  return result;
}

// detail columns are found by meaning, not exact spelling
function detail(r, re) {
  const d = r.details || {};
  for (const k of Object.keys(d)) if (re.test(k)) return d[k];
  return null;
}
const PICKUP_LOC = /pick.?up.*loc/i;
const PICKUP_DATE = /pick.?up.*date/i;
const DROPOFF_LOC = /(drop.?off|return).*loc/i;
const DROPOFF_DATE = /(drop.?off|return).*date/i;

function pickupOf(r) { return resolveLocation(detail(r, PICKUP_LOC)); }

module.exports = { resolveLocation, pickupOf, detail, PICKUP_LOC, PICKUP_DATE, DROPOFF_LOC, DROPOFF_DATE };
