# Annual Cal

A wall calendar for the browser. Scan a 12 × 31 year sheet, add short labels, notes and category colors, or switch to Month and Week views.

The locale picker beside Sign in or the account control defaults to Ontario, Canada. Choose a country and, where supported, a province, state or region, or turn holidays off. Holidays appear as a read-only overlay in every view. The picker changes holidays only; week start and date formatting stay the same.

[Open the calendar](https://annual-cal.stephenjoly.net/) · [Try the sample calendar](https://annual-cal.stephenjoly.net/?demo=1)

## Your calendar

Without an account, the current year opens with edits saved in this browser. Clearing site data erases local edits. Sign in with Google or a passwordless email link delivered by Resend to sync annual plans across devices. First sign-in offers optional carry-over of local current/next-year entries, followed by a two-step Welcome / Choose year flow when starting fresh.

Create plans for this year or next year: 2026 and 2027 during 2026, rolling forward automatically. Existing plans stay accessible after rollover. The year heading switches plans; Plans opens Profile / Manage Plans, where you can create, open, delete plans or sign out. Your last-viewed plan opens on return. The sample calendar uses isolated browser storage and never accesses accounts or personal entries.

The locale choice stays on this device, separately for personal and demo mode, and holidays follow the active annual plan year. Run `npm test` for storage, holiday, shared calendar, auth, plan, startup and API integration checks; `npm run build` builds the client, server and SQL migrations.

## Development

Use Node 22 and PostgreSQL. Run `npm ci`, copy `.env.example` to `.env`, then configure the variables below. Run `npm run dev` to start the Hono API and Vite client together; Vite proxies `/api` to the local server on port 8080.

| Variable | Local / Dokploy purpose |
| --- | --- |
| `PORT` | API port; defaults to `8080` |
| `TRUST_PROXY` | Defaults to `true` in production behind Traefik and `false` in development. Enable only behind a trusted proxy that overwrites `X-Real-IP`; set `false` for direct connections to ignore forwarded IP headers. |
| `APP_URL` | Browser origin: `http://localhost:5173` locally, deployed HTTPS origin in Dokploy |
| `DATABASE_URL` | Local PostgreSQL URL or Dokploy internal PostgreSQL service connection string |
| `SESSION_SECRET` | Strong random session signing secret; keep outside version control |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Optional Google OAuth credentials |
| `RESEND_API_KEY`, `EMAIL_FROM` | Optional Resend key and verified sender for magic links |

Configure Google's authorized callback as `${APP_URL}/api/auth/google/callback`. Sign-in providers appear only when configured. Store production variables in the Dokploy application environment; keep secrets out of source control.

## Checks and deployment

Run `npx tsc -b --noEmit`, `npx vitest run src/` and `npx vite build` for client verification. `npm test` runs the full test suite; `npm run build` compiles both client and server, and `npm start` runs the built server.

The root Dockerfile builds a Node 22 + Hono application serving `/api/*` and the built Vite SPA on port 8080, including `/profile` deep links. Provision PostgreSQL within the same Dokploy project and use its internal connection string. Numbered SQL migrations run automatically on startup. Production requires an explicit public HTTPS `APP_URL` (loopback hosts are rejected). Configure `APP_URL` to match the public HTTPS domain and set the runtime environment variables above before deploying.
