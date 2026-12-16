// Small table store on top of the Google Sheet: each table is a tab with a
// header row (Users, History, Usage). Rows are read as objects keyed by
// header and written back by header, so columns can be reordered or added
// by hand in Google Sheets without breaking anything.
//
// Writing needs the sheet to be shared with the service account as Editor.
// writeStatus() says whether that works, with a message for the admin.
const { getSheetsApi, setSheetsApi } = require("./sheets");

const sheets = () => getSheetsApi();
const SHEET_ID = () => process.env.GOOGLE_SHEET_ID;

/** Tests swap in a fake Sheets API. */
function __setApi(fake) { setSheetsApi(fake); meta = null; headerCache.clear(); writeState = { ok: null, message: null, checkedAt: 0 }; }

let meta = null; // { titles: Map(title -> sheetId), first: title, at }
async function loadMeta(force = false) {
  if (meta && !force && Date.now() - meta.at < 10 * 60 * 1000) return meta;
  const res = await sheets().spreadsheets.get({
    spreadsheetId: SHEET_ID(),
    fields: "sheets(properties(sheetId,title,index))",
  });
  const props = (res.data.sheets || []).map((s) => s.properties).sort((a, b) => a.index - b.index);
  meta = { titles: new Map(props.map((p) => [p.title, p.sheetId])), first: props[0]?.title, at: Date.now() };
  return meta;
}

const quote = (title) => `'${String(title).replace(/'/g, "''")}'`;

function colLetter(n) { // 0 -> A
  let s = "";
  n += 1;
  while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); }
  return s;
}

const headerCache = new Map(); // title -> header array

/** Create the tab with its header row if missing; add missing header columns. */
async function ensureTab(title, headers) {
  const m = await loadMeta();
  if (!m.titles.has(title)) {
    await sheets().spreadsheets.batchUpdate({
      spreadsheetId: SHEET_ID(),
      requestBody: { requests: [{ addSheet: { properties: { title, gridProperties: { frozenRowCount: 1 } } } }] },
    });
    await loadMeta(true);
  }
  const res = await sheets().spreadsheets.values.get({ spreadsheetId: SHEET_ID(), range: `${quote(title)}!1:1` });
  const current = (res.data.values?.[0] || []).map((h) => String(h).trim());
  const missing = headers.filter((h) => !current.includes(h));
  if (missing.length) {
    const next = [...current, ...missing];
    await sheets().spreadsheets.values.update({
      spreadsheetId: SHEET_ID(),
      range: `${quote(title)}!A1`,
      valueInputOption: "RAW",
      requestBody: { values: [next] },
    });
    headerCache.set(title, next);
  } else {
    headerCache.set(title, current);
  }
  return headerCache.get(title);
}

/** Header row of a tab, creating the tab or any missing column first. */
async function headFor(title, headers = []) {
  const h = headerCache.get(title);
  if (h && headers.every((x) => h.includes(x))) return h;
  return ensureTab(title, headers);
}

/** All rows of a tab as objects; _row is the sheet row number (2 = first data row). */
async function readTab(title, headers) {
  const head = await headFor(title, headers);
  const res = await sheets().spreadsheets.values.get({ spreadsheetId: SHEET_ID(), range: `${quote(title)}!A:${colLetter(Math.max(head.length - 1, 0))}` });
  const [, ...rows] = res.data.values || [];
  return rows.map((row, i) => {
    const o = { _row: i + 2 };
    head.forEach((h, c) => { o[h] = row[c] ?? ""; });
    return o;
  });
}

/** Like readTab, but returns [] (and never creates anything) when the tab does not exist. */
async function readTabIfExists(title) {
  const m = await loadMeta();
  if (!m.titles.has(title)) return [];
  const res = await sheets().spreadsheets.values.get({ spreadsheetId: SHEET_ID(), range: `${quote(title)}!A:Z` });
  const [head = [], ...rows] = res.data.values || [];
  const h = head.map((x) => String(x).trim());
  return rows.map((row, i) => {
    const o = { _row: i + 2 };
    h.forEach((k, c) => { o[k] = row[c] ?? ""; });
    return o;
  });
}

const toCells = (head, obj) => head.map((h) => (obj[h] === undefined || obj[h] === null ? "" : String(obj[h])));

async function appendRows(title, headers, objs) {
  if (!objs.length) return;
  const head = await headFor(title, headers);
  await sheets().spreadsheets.values.append({
    spreadsheetId: SHEET_ID(),
    range: `${quote(title)}!A1`,
    valueInputOption: "RAW",
    insertDataOption: "INSERT_ROWS",
    requestBody: { values: objs.map((o) => toCells(head, o)) },
  });
}

/** Append plain rows of values (no header handling: used for the n8n tab). */
async function appendValues(title, rows) {
  await sheets().spreadsheets.values.append({
    spreadsheetId: SHEET_ID(),
    range: `${quote(title)}!A1`,
    valueInputOption: "RAW",
    insertDataOption: "INSERT_ROWS",
    requestBody: { values: rows },
  });
}

/** Overwrite one row with obj (columns not in obj are kept as they were in `prev`). */
async function updateRow(title, headers, rowNumber, obj, prev = {}) {
  const head = await headFor(title, headers);
  await sheets().spreadsheets.values.update({
    spreadsheetId: SHEET_ID(),
    range: `${quote(title)}!A${rowNumber}:${colLetter(head.length - 1)}${rowNumber}`,
    valueInputOption: "RAW",
    requestBody: { values: [toCells(head, { ...prev, ...obj })] },
  });
}

/** Overwrite several whole rows in one call: [{ row, obj }]. */
async function updateRows(title, headers, list) {
  if (!list.length) return;
  const head = await headFor(title, headers);
  await sheets().spreadsheets.values.batchUpdate({
    spreadsheetId: SHEET_ID(),
    requestBody: {
      valueInputOption: "RAW",
      data: list.map(({ row, obj }) => ({ range: `${quote(title)}!A${row}:${colLetter(head.length - 1)}${row}`, values: [toCells(head, obj)] })),
    },
  });
}

/** Write single cells: [{ title, row, col (0-based), value }] in one call. */
async function writeCells(cells, valueInputOption = "USER_ENTERED") {
  if (!cells.length) return;
  await sheets().spreadsheets.values.batchUpdate({
    spreadsheetId: SHEET_ID(),
    requestBody: {
      valueInputOption,
      data: cells.map((c) => ({ range: `${quote(c.title)}!${colLetter(c.col)}${c.row}`, values: [[c.value]] })),
    },
  });
}

async function readRange(range) {
  const res = await sheets().spreadsheets.values.get({ spreadsheetId: SHEET_ID(), range });
  return res.data.values || [];
}

async function firstTabTitle() { return (await loadMeta()).first; }

// ── Can we write? ────────────────────────────────────────
let writeState = { ok: null, message: null, checkedAt: 0 };

function explain(err) {
  const code = err?.code || err?.response?.status;
  const email = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL || "the service account";
  if (code === 403 || /permission|insufficient/i.test(err?.message || "")) {
    return `The dashboard can read the Google Sheet but not write to it. Open the sheet, click Share, and give ${email} the Editor role.`;
  }
  if (code === 404) return "The Google Sheet was not found. Check GOOGLE_SHEET_ID on the server.";
  return `Google Sheets error: ${err?.message || err}`;
}

/** Ensures the Users tab exists (which needs write access) and remembers the result. */
async function writeStatus(force = false) {
  if (!force && writeState.checkedAt && Date.now() - writeState.checkedAt < (writeState.ok ? 10 * 60e3 : 30e3)) return writeState;
  try {
    const head = await ensureTab("Users", ["id"]);
    // a harmless real write (header cell rewritten with its own value):
    // a tab that already exists says nothing about write access
    await sheets().spreadsheets.values.update({
      spreadsheetId: SHEET_ID(), range: `${quote("Users")}!A1`, valueInputOption: "RAW", requestBody: { values: [[head[0]]] },
    });
    writeState = { ok: true, message: null, checkedAt: Date.now() };
  } catch (err) {
    writeState = { ok: false, message: explain(err), checkedAt: Date.now() };
  }
  return writeState;
}

module.exports = {
  __setApi, ensureTab, readTab, readTabIfExists, loadMeta, appendValues, updateRows, appendRows, updateRow, writeCells, readRange, firstTabTitle,
  writeStatus, explain, colLetter, quote,
};
