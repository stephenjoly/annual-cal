# Annual Cal

A 2027 wall calendar for the browser. Each month occupies one row across the year sheet. Pick any day to add a short label, longer notes, or a category color. Use the Month and Week controls to look more closely at a date.

[Open the calendar](https://annual-cal.staging.stephenjoly.net/) · [Try the sample calendar](https://annual-cal.staging.stephenjoly.net/?demo=1)

## Your calendar

Edits are stored on the current device in this browser. Clearing site data erases those edits. The sample calendar uses separate browser storage. Account sync is outside this release.

## Development

Use the Node version specified in the Dockerfile. Run `npm ci`, then `npm run dev`. Run `npm test` for the storage checks and `npm run build` for the production bundle.

Dokploy builds the root Dockerfile from the GitHub repository’s main branch. The hosted app serves static files.
