# Annual Cal

A 2027 wall calendar for the browser. Each month occupies one row across the year sheet. Pick any day to add a short label, longer notes, or a category color. Use the Month and Week controls to look more closely at a date.

The locale picker beside Sign in defaults to Ontario, Canada. Choose a country and, where supported, a province, state or region, or turn holidays off. Holidays appear as a read-only overlay in every view. The picker changes holidays only; week start and date formatting stay the same.

[Open the calendar](https://annual-cal.stephenjoly.net/) · [Try the sample calendar](https://annual-cal.stephenjoly.net/?demo=1)

## Your calendar

Edits and the locale choice are stored on the current device in this browser. Clearing site data erases them. The sample calendar (`?demo=1`) stores its entries and locale choice separately from your personal calendar. Account sync is outside this release.

## Development

Use the Node version specified in the Dockerfile. Run `npm ci`, then `npm run dev`. Run `npm test` for the storage and holiday checks and `npm run build` for the production bundle.

Dokploy builds the root Dockerfile from the GitHub repository’s main branch. The hosted app serves static files.
