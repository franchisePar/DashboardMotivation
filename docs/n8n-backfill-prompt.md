Build a NEW, separate workflow called "Backfill reservations since 01/09/2026". Do NOT modify or deactivate my live workflow (On Message Received → Extract Reservation Data → Save to Dashboard): only read it to copy its code. This backfill runs by hand, once, to fill the information missing from my Google Sheet using the reservation emails received from 01/09/2026 until now.

Prerequisite: the live "Extract Reservation Data" code must already contain the extractCharges / extractBookingInfo update (Time & Mileage, Extras, Extras Sum, Extras Count, Tax, Prepaid, Rate Plan, Broker Ref, Car Model) and the sheet must already have those 9 headers. If not, stop and tell me.

STRICT RULES (my live dashboard depends on them)
- Never change these columns on a row that already exists: reservation number, brand, status, country, receivedAt.
- Never overwrite a cell that already has a value. Only fill EMPTY cells (admins corrected some values by hand).
- Never write an empty value.
- A booking that is not in the sheet at all is added as a new row, with receivedAt = the date of its FIRST email (not the date the backfill runs).
- Do not rename, move, reorder or delete any column. No new columns except the 9 above.

NODES (in this order)
1. Manual Trigger.
2. Microsoft Outlook — "Get Many" messages, same Outlook account and the same folder(s) the live trigger watches (if reservation emails were moved to other folders, include those folders too). Return All. Filter: receivedDateTime ≥ 2026-09-01T00:00:00Z (and ≤ now). Make sure each item has subject, body (full HTML content, as `body.content` like the live trigger gives it) and receivedDateTime. Only reservation emails: keep the messages whose subject contains "Reservation" (same emails the live workflow processes).
3. Code "Extract (backfill)" — copy the WHOLE code of the live "Extract Reservation Data" node, then make only these 3 changes:
   a) Right after `const items = $input.all();` add:
      ```js
      // oldest email first, so a later email's value wins when merging
      items.sort((a, b) => new Date(a.json.receivedDateTime || 0) - new Date(b.json.receivedDateTime || 0));
      ```
   b) Replace the line
      `const receivedAt = new Date().toLocaleString('sv-SE').replace('T', ' ').slice(0, 19);`
      with
      ```js
      // the email's real date (Morocco time), not the time of the backfill
      const receivedAt = item.receivedDateTime
        ? new Date(item.receivedDateTime).toLocaleString('sv-SE', { timeZone: 'Africa/Casablanca' }).replace('T', ' ').slice(0, 19)
        : new Date().toLocaleString('sv-SE').replace('T', ' ').slice(0, 19);
      ```
   c) Keep `const DEBUG = false;`. Change nothing else.
4. Google Sheets — "Get Many Rows" (read all rows) of the same document and the same tab the live "Save to Dashboard" node writes to. Name it "Read sheet". Connect it after "Extract (backfill)" and set it to execute ONCE (Settings → Execute Once), so it reads the sheet a single time.
5. Code "Merge with sheet" (Run Once for All Items), connected after "Read sheet", with exactly this code:
```js
// DRY_RUN = true → writes nothing: shows what would be filled. Set to false only after I approve.
const DRY_RUN = true;
const CORE = ['reservation number', 'brand', 'status', 'country', 'receivedAt'];
const key = (v) => String(v || '').toUpperCase().trim();
const isEmpty = (v) => v === undefined || v === null || String(v).trim() === '';
const existing = new Map();
for (const { json: r } of $('Read sheet').all()) { const k = key(r['reservation number']); if (k && !existing.has(k)) existing.set(k, r); }

// all emails of one reservation, oldest first: a later email's value wins
const emailItems = $('Extract (backfill)').all();
const merged = new Map();
for (const { json: e } of emailItems) {
  const k = key(e['reservation number']);
  if (!k) continue;
  const m = merged.get(k) || { firstAt: e.receivedAt, data: {} };
  for (const [f, v] of Object.entries(e)) if (!isEmpty(v)) m.data[f] = v;
  merged.set(k, m);
}

const out = [];
const stats = { emailsRead: emailItems.length, reservationsInEmails: merged.size, rowsToUpdate: 0, rowsToAdd: 0, cellsToFill: {} };
for (const [k, { firstAt, data }] of merged) {
  const row = existing.get(k);
  if (row) {
    const upd = { 'reservation number': row['reservation number'] };
    for (const [f, v] of Object.entries(data)) {
      if (CORE.includes(f) || !isEmpty(row[f])) continue; // never touch core columns or a cell that has a value
      upd[f] = v;
      stats.cellsToFill[f] = (stats.cellsToFill[f] || 0) + 1;
    }
    if (Object.keys(upd).length > 1) { out.push({ json: upd }); stats.rowsToUpdate++; }
  } else {
    out.push({ json: { ...data, receivedAt: firstAt } }); // booking missing from the sheet: add it with its real date
    stats.rowsToAdd++;
  }
}
if (DRY_RUN) return [{ json: { DRY_RUN: true, ...stats, firstItems: out.slice(0, 20).map((i) => i.json) } }]; // one item only: nothing to write
return out;
```
6. Loop Over Items (Split in Batches), batch size 100.
7. Google Sheets — "Append or Update Row", same document and tab as the live "Save to Dashboard", Column to match on = "reservation number", Map Each Column Automatically (fields not found in the sheet: ignore them, never create columns). It must only write the fields present in each item (items for existing rows contain only the reservation number and the cells to fill).
8. Wait 3 seconds, then back to the loop (to stay under the Google Sheets limit of about 60 writes per minute).

Guard: when DRY_RUN is true, the Merge node outputs ONE summary item (with the first 20 rows inside it as `firstItems`); nothing may reach the Google Sheets write node in that case. Add an IF node right after "Merge with sheet": continue to the loop only when the item has no `DRY_RUN` field.

HOW TO RUN
1. Before anything, remind me to make a backup: Google Sheets → File → Make a copy of the whole spreadsheet. (Do not duplicate the tab inside the same file: the dashboard reads the first tab.)
2. Run with DRY_RUN = true. Show me the summary: emailsRead, reservationsInEmails, rowsToUpdate, rowsToAdd, cellsToFill per column, plus the 20 rows in `firstItems`. Wait for my OK.
3. If the Outlook node returns more than 5,000 messages or times out, run it month by month instead (September, October, November, December) by changing the date filter, and tell me.
4. After my OK: set DRY_RUN = false, run once, and report how many rows were updated and added. Then deactivate/leave this workflow inactive. Never schedule it.

TEST before the real run (with DRY_RUN = true): for one reservation I know, check that
- an existing row keeps its status, brand, country, receivedAt and any value already in the sheet;
- only its empty cells appear in the item (e.g. Time & Mileage, Extras, Tax);
- a reservation with a Confirmed email and a later Canceled email is NOT changed back to Confirmed.
