# Annual Cal

Annual Cal is a personal wall planner for seeing the shape of a year. The year sheet has 12 month rows and 31 numbered columns. Each real date has one optional category, a short label and optional notes. Year, Month and Week views share entries, with keyboard navigation and a centered day editor.

Visitors start with the current year and save locally in their browser. Optional passwordless accounts use Google OAuth or Resend email magic links to sync annual plans across devices. On first sign-in, visitors can carry over local entries for the current and next year, or start fresh through a two-step Welcome / Choose year carousel. Local entries are retained until an import succeeds; abandoning onboarding does not erase them.

New plans can be created for this year and next year (2026 and 2027 in 2026), rolling over automatically. Existing plans remain accessible in later years. Signed-in visitors return to their last-viewed plan, switch plans through the year heading, and open Profile / Manage Plans to create, open or permanently delete plans and sign out.

The `?demo=1` route uses synthetic current-year entries and separate browser storage. It never checks accounts, imports personal entries or writes to cloud plans.

The top-right locale picker sits beside the Sign in or account control. It defaults to Ontario, Canada (`CA` / `ON`), supports country and available province, state or region choices, and can turn holidays off. In v1 it controls only the holiday overlay, not week start or date formatting. Holidays are read-only context in Year, Month and Week views and do not become personal entries.

Locale choices are saved on this device, separately for personal and demo mode. Holidays update to match the active annual plan year.

## Stack

React, TypeScript and Vite; Node 22 with Hono serves the API and built SPA. PostgreSQL is managed inside the same Dokploy project. Google OAuth and Resend provide optional passwordless sign-in.
