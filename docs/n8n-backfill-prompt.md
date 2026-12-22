Build a NEW, separate workflow called "Re-read reservation emails since 01/09/2026". Do NOT modify or deactivate my live workflow (On Message Received → Extract Reservation Data → Save to Dashboard): only read it to copy its code. Do NOT write anything to the dashboard's Google Sheet.

Goal: re-read every reservation email received from 01/09/2026 until now, extract all the data with the same code as the live workflow (including the new fields Time & Mileage, Extras, Extras Sum, Extras Count, Tax, Prepaid, Rate Plan, Broker Ref, Car Model), and write ONE ROW PER EMAIL into a NEW, separate spreadsheet that I will export as CSV.

Prerequisite: the live "Extract Reservation Data" code must already contain the extractCharges / extractBookingInfo update. If it does not, stop and tell me.

NODES (in this order)
1. Manual Trigger.
2. Microsoft Outlook — "Get Many" messages, same Outlook account and the same folder(s) the live trigger watches (plus any folder the reservation emails were moved to). Return All. Output: **Raw** (not Simplified: the code needs the full HTML body in `body.content` and `receivedDateTime`, exactly like the live trigger gives them). Filter on the received date with TWO bounds, one month at a time: receivedDateTime ≥ start of the month AND < start of the next month (e.g. ≥ 2026-09-01T00:00:00Z and < 2026-10-01T00:00:00Z). Put the two dates in a Set node "Period" before this node (fields `from` and `to`) so I only change them there. Keep only the messages whose subject contains "Reservation".
3. Code "Extract (re-read)" — copy the WHOLE code of the live "Extract Reservation Data" node, then make only these changes:
   a) Right after `const items = $input.all();` add:
      ```js
      // oldest email first
      items.sort((a, b) => new Date(a.json.receivedDateTime || 0) - new Date(b.json.receivedDateTime || 0));
      ```
   b) Replace the line
      `const receivedAt = new Date().toLocaleString('sv-SE').replace('T', ' ').slice(0, 19);`
      with
      ```js
      // the email's real date (Morocco time), not the time of this run
      const receivedAt = item.receivedDateTime
        ? new Date(item.receivedDateTime).toLocaleString('sv-SE', { timeZone: 'Africa/Casablanca' }).replace('T', ' ').slice(0, 19)
        : '';
      ```
   c) In `results.push({ json: { ... } })`, add one field after `receivedAt: receivedAt,`:
      `'Email Subject': emailSubject,`
   d) Keep `const DEBUG = false;`. Change nothing else.
4. Code "Fixed columns" (Run Once for All Items) — same columns in the same order for every row, empty when not found:
```js
const COLUMNS = ['reservation number', 'brand', 'status', 'country', 'receivedAt', 'Email Subject',
  'Reservation Date', 'Broker', 'Broker Ref', 'Rate Plan',
  'Pick-up Location', 'Pick-up Date', 'Drop-off Location', 'Drop-off Date', 'Rental Days',
  'Car Group', 'Car Model', 'Total Price', 'Time & Mileage', 'Tax', 'Prepaid',
  'Extras', 'Extras Sum', 'Extras Count'];
return $input.all().map(({ json }) => ({ json: Object.fromEntries(COLUMNS.map((c) => [c, json[c] ?? ''])) }));
```
5. Google Sheets — first create a NEW spreadsheet named "Reservations re-read 2026-09 to now" (a separate file, not a tab in the dashboard's spreadsheet). Put the 24 column names above in row 1, in that order. Then use "Append Row" (not Append or Update: every email is its own row, even when a reservation has several emails) with Map Each Column Automatically.
   If a month has more than 1,000 rows, put a Loop Over Items (batch size 500) before it with a Wait of 3 seconds after each batch.

HOW TO RUN
1. Test 1, one known email: temporarily filter the Outlook node on subject containing "V100003499" and run. Show me the row. It must be: reservation number V100003499, brand MOVIS, status Confirmed, country MOROCCO, Reservation Date 2026-12-22 14:43, Broker "MV1336 Discover Car Hire PP", Broker Ref D015906498-7FV8, Rate Plan RATE RBA MARCH MD NORMAL AIRPORT, Pick-up Location and Drop-off Location "Rabat Salé Airport (RBA)", Pick-up Date 2027-03-02 11:00, Drop-off Date 2027-03-25 10:00, Rental Days 23, Car Group ECMV, Car Model Dacia Sandero or Similar, Total Price 207,83, Time & Mileage 207,828, Tax 34,64, Prepaid 207,83, Extras "CDW included with an excess between from € 1400 to € 3000: 0 | Addional Driver Free PP: 0", Extras Sum 0,00, Extras Count 0.
2. Test 2: remove the subject filter, set the Period to September 2026, limit the Outlook node to 10 messages, run, and show me the 10 rows. Then delete those test rows from the new spreadsheet (keep row 1, the headers).
3. Wait for my OK. Then remove the limit and run one month at a time, appending into the same new spreadsheet: September (2026-09-01 → 2026-10-01), October (→ 2026-11-01), November (→ 2026-12-01), December (2026-12-01 → tomorrow's date). Never run the same month twice (it would duplicate rows).
4. After each month, report: emails read, rows written, emails skipped (On-Request / no reservation number).
5. Leave this workflow inactive. Never schedule it.
