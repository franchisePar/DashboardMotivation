// "History" tab: every change made from the admin side, who made it and
// when, with the old and new value (so data edits can be undone).
const crypto = require("crypto");
const store = require("./store");

const TAB = "History";
const HEADERS = ["id", "at", "by", "action", "reservation", "row", "field", "oldValue", "newValue", "note", "undoneAt", "undoneBy", "ref"];
// ref: internal id of what changed (a revenue correction, a car, a price fill)

async function addHistory(entries) {
  const list = (Array.isArray(entries) ? entries : [entries]).map((e) => ({
    id: e.id || crypto.randomBytes(6).toString("hex"),
    at: new Date().toISOString(),
    ...e,
  }));
  await store.appendRows(TAB, HEADERS, list);
  return list;
}

async function readHistory() {
  const rows = await store.readTab(TAB, HEADERS);
  return rows.reverse(); // newest first
}

async function markUndone(entry, by) {
  await store.updateRow(TAB, HEADERS, entry._row, { undoneAt: new Date().toISOString(), undoneBy: by }, entry);
}

module.exports = { addHistory, readHistory, markUndone, HISTORY_HEADERS: HEADERS };
