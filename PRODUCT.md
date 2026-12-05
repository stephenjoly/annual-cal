# Annual Cal

Annual Cal is a personal browser calendar for seeing the shape of 2027 on a large monitor. The primary task is to scan a year of short labels and category colors, then click a date to record or change a plan.

The year sheet has 12 month rows and 31 numbered columns. Each real date owns one optional category, a short visible label, and optional notes. Month and Week views share the same entries. Smaller screens scroll, and past dates fade into dark gray.

The top-right locale picker sits beside the Sign in placeholder. It defaults to Ontario, Canada (`CA` / `ON`), supports country and available province, state or region choices, and can turn holidays off. In v1 it controls only the holiday overlay, not week start or date formatting. Holidays are read-only context in Year, Month and Week views and do not become personal entries.

A new browser starts with an empty calendar. The demo route (`?demo=1`) contains synthetic entries. Entries and locale choices are stored locally, separately for the personal calendar and demo mode. Data stays on the device. The account control is a placeholder.

## Stack

React, TypeScript and Vite, served as static assets from a Dokploy application backed by the public GitHub repository.
