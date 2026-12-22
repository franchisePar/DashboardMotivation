Update my existing workflow (On Message Received → Extract Reservation Data → Save to Dashboard) so it also saves the vehicle charges of each reservation email. Do NOT rebuild the workflow and do NOT change its behaviour for anything else: same trigger, same 3 nodes, same connections, same Google Sheet and tab, same "appendOrUpdate" on the reservation number. Leave the unconnected "Return Clean JSON" node as it is.

WHAT MUST NOT CHANGE (my live dashboard reads these):
- Columns A–E of the sheet stay exactly as they are: reservation number, brand, status, country, receivedAt.
- All existing detail columns and their names stay exactly as they are (Pick-up Location, Pick-up Date, Drop-off Location, Drop-off Date, Car Group, Total Price, Rental Days, Broker, Reservation Date). Do not rename, move, reorder or delete any column.
- A detail is only sent when it was found in the email, so a cancellation email never blanks values saved earlier. Keep that rule for the new fields.
- Keep DEBUG = false.

1) CODE NODE "Extract Reservation Data" — add, don't rewrite.
Add the two functions below right ABOVE the line `for (let idx = 0; idx < items.length; idx++) {`:

```js
// ── VEHICLE CHARGES: time & mileage, extras, tax, prepaid ──
const CHARGE_STOP = /^(pick[\s-]?up|return|drop[\s-]?off|request source|vehicle class|broker|rental duration|car\b|renter)/i;
const CHARGE_LINE = /^(.+?)\s*(?::|\t)\s*(-?\d[\d\s.,']*)\s*(€|EUR|MAD|USD|GBP|\$|£|DH|DHS)?\s*$/i;
function toNumber(raw) {
  let n = String(raw).replace(/[\s']/g, '');
  const c = n.lastIndexOf(','), d = n.lastIndexOf('.');
  if (c > -1 && d > -1) n = c > d ? n.replace(/\./g, '').replace(',', '.') : n.replace(/,/g, '');
  else if (c > -1) n = n.replace(',', '.');
  const v = parseFloat(n);
  return isFinite(v) ? v : null;
}
function extractCharges(lines) {
  const out = {};
  const start = lines.findIndex((l) => /^(vehicle\s+)?charges\s*:?\s*$/i.test(l.replace(/\t+/g, ' ').trim()));
  if (start < 0) return out;
  const extras = [];
  let comma = false;
  for (let i = start + 1; i < Math.min(lines.length, start + 40); i++) {
    const line = lines[i].trim();
    if (CHARGE_STOP.test(line)) break;
    const m = line.match(CHARGE_LINE);
    if (!m) continue;
    const name = m[1].replace(/\t+/g, ' ').replace(/\s+/g, ' ').trim();
    const raw = m[2].trim();
    const value = toNumber(raw);
    if (value === null) continue;
    if (raw.includes(',') && !raw.includes('.')) comma = true;
    if (/time\s*(&|and)\s*mil/i.test(name)) out['Time & Mileage'] = raw;
    else if (/^(tax|taxes|vat|tva)\b/i.test(name)) out['Tax'] = raw;
    else if (/^total\b/i.test(name)) continue; // already saved as "Total Price"
    else if (/pre-?paid/i.test(name)) out['Prepaid'] = raw;
    else extras.push({ name: name.slice(0, 80), raw, value });
  }
  if (extras.length) {
    const sum = extras.reduce((s, e) => s + e.value, 0);
    out['Extras'] = extras.map((e) => `${e.name}: ${e.raw}`).join(' | ').slice(0, 1000);
    out['Extras Sum'] = comma ? sum.toFixed(2).replace('.', ',') : sum.toFixed(2);
    out['Extras Count'] = String(extras.filter((e) => e.value > 0).length);
  }
  return out;
}
// Rate plan, the broker's own reference and the car model
function extractBookingInfo(lines) {
  const out = {};
  for (const l of lines) {
    const line = l.replace(/\t+/g, ' ').trim();
    let m;
    if (!out['Rate Plan'] && (m = line.match(/^rate\s*:?\s+(.{3,80})$/i)) && !/\d+[.,]\d{2}\s*$/.test(m[1])) out['Rate Plan'] = m[1].trim();
    else if (!out['Broker Ref'] && (m = line.match(/^your\s*ref\.?\s*:?\s+(\S.{1,60})$/i))) out['Broker Ref'] = m[1].trim();
    else if (!out['Car Model'] && (m = line.match(/^car\s*(?:model)?\s*:\s*(.{2,80})$/i))) out['Car Model'] = m[1].trim();
  }
  return out;
}
```

Then, inside the loop, find this line:
  `if (reservationDate) details['Reservation Date'] = reservationDate;`
and add right AFTER it (and change nothing else in the loop):
```js
  // charges and booking info: only the fields found are sent
  Object.assign(details, extractCharges(lines), extractBookingInfo(lines));
```

Do not change any other line of the code: not the status detection, not the reservation number, not brand/country/broker, not the dates, not extractDetails, not the "Total Price" rule.

New fields this adds (only when found in the email):
- Time & Mileage — the "Time&Mileage" amount, as written (e.g. 207,828)
- Extras — every other charge line as "name: amount", separated by " | ", including the 0 ones (e.g. "CDW included with an excess between from € 1400 to € 3000: 0 | Addional Driver Free PP: 0")
- Extras Sum — the sum of the extras (e.g. 45,50)
- Extras Count — how many extras cost more than 0
- Tax — e.g. 34,64
- Prepaid — the "PrepaidAmount" value
- Rate Plan — e.g. RATE RBA MARCH MD NORMAL AIRPORT
- Broker Ref — the "Your Ref." value (e.g. D015906498-7FV8)
- Car Model — e.g. Dacia Sandero or Similar
Use these exact names: don't put the words "Price", "Amount" or "Total" in a new column name.

2) GOOGLE SHEET
- Add these 9 headers to row 1 of the same tab, AFTER the last existing header (no gaps, nothing inserted between existing columns): Time & Mileage, Extras, Extras Sum, Extras Count, Tax, Prepaid, Rate Plan, Broker Ref, Car Model.
- Every column must end at or before column Z (the dashboard reads A:Z). If the last new header would land after Z, stop and tell me instead of adding it.

3) NODE "Save to Dashboard" (Google Sheets, appendOrUpdate)
- Keep the operation, the document, the sheet and "Column to match on" = reservation number exactly as they are.
- If the mapping is "Map Each Column Automatically": nothing to change once the headers exist. If it asks how to handle fields not in the sheet, choose to insert them as new columns, never "Error".
- If the mapping is manual: add the 9 new fields to the mapping, each to the column with the same name. Do not touch the existing mappings.

4) TEST before activating
Run the Code node with this email body (as text) and subject "Movis Car Rental New Reservation [Confirmed]: V100003499":

Your Ref. D015906498-7FV8
Reservation Date 22/12/2026 14:43
Rate RATE RBA MARCH MD NORMAL AIRPORT
Vehicle Charges:
Time&Mileage: 207,828
CDW included with an excess between from € 1400 to € 3000: 0
Addional Driver Free PP: 0
Tax: 34,64
Total: 207,83
PrepaidAmount : 207,83
Pick up Location: Name: Rabat Salé Airport (RBA)
Code: RBA
Date: 02/03/2027 11:00
Return Location: Name: Rabat Salé Airport (RBA)
Code: RBA
Date: 25/03/2027 10:00
Vehicle Class: ECMV
Broker: MV1336 Discover Car Hire PP (MOVIS MOROCCO)
Rental Duration: 23 days
Car: Dacia Sandero or Similar

The output must contain, as before: reservation number V100003499, brand MOVIS, status Confirmed, country MOROCCO, Total Price 207,83, Car Group ECMV, Rental Days 23, the pick-up and drop-off dates and locations. And in addition: Time & Mileage 207,828 · Tax 34,64 · Prepaid 207,83 · Extras "CDW included with an excess between from € 1400 to € 3000: 0 | Addional Driver Free PP: 0" · Extras Sum 0,00 · Extras Count 0 · Rate Plan RATE RBA MARCH MD NORMAL AIRPORT · Broker Ref D015906498-7FV8 · Car Model Dacia Sandero or Similar.
Also check that a cancellation email (subject "... [Canceled]: V100003499", short body without charges) outputs only the core columns plus what it contains: no empty new fields.

Show me the Code node output for both tests and the list of sheet headers before you activate the workflow.
