# Wave 7 merge verification

Merged origin/main (PR #3, f2aeeb7) into plan/user-accounts-annual-plans without pushing.

Resolutions retain both dependency trees, all storage exports/tests, account/onboarding/profile flows, plan-bound editing and pending-save guards. The full holiday picker, overlay, tooltip, captions, editor indicator, legend and accessible labels are integrated. Holiday computation/count depend on activeYear. Demo locale storage remains separate. Product/design/readme docs cover both features.

Validation: **299 tests in 10 files pass**; full client/server production build and migration copy pass; git diff --check passes. Dependency-tree preservation checked against both parents; original holiday engine source is unchanged and all original holiday/storage test cases remain.

Chromium 158.0.8127.91 checked the built SPA through the compiled Hono app with synthetic in-memory accounts/plans. No database or external auth services were contacted. Logged-out and signed-in headers passed at 1440×900, 900×900 and 390×844: no overlaps, clipped controls or horizontal page overflow; locale popovers fit. Mobile profile and demo also fit. Zero console errors or warnings.

Switching 2027 → 2026 → 2027 showed 11 Ontario holidays each time, all keyed to the active year. Family Day moved between February 15, 2027 and February 16, 2026. Country/state changes, hover tooltip, editor holiday indicator, Month/Week captions and personal/demo locale isolation passed. Screenshots in this folder cover all header sizes, mobile profile/editor, and Month/Week views.

Inherited warnings: Vite flags the lazy holiday data chunk (1.45 MB before gzip); Impeccable detect flags PR #3's 3px holiday editor accent border, retained to preserve requested styling.

## Local review

Preview: http://127.0.0.1:4187 — temporary compiled Hono app, synthetic in-memory data. Playwright CLI session wave7 retains the synthetic signed-in session. No .env is loaded; no PostgreSQL, Google or Resend connection is used. Temporary scripts were removed; the running local fixture is disposable, and seeded data disappears when stopped.

1. In the wave7 browser, select Year. Switch 2026/2027 through the year heading; inspect February Family Day and the locale popover count/year.
2. Open February 15, 2027. Confirm Family Day in the editor; Cancel, then select Month and Week to see the holiday captions.
3. Change locale to US / New York, then restore CA / Ontario. Toggle holidays off/on.
4. Resize to 1440×900, 900×900 and 390×844; compare the header and open picker with matching screenshots. Open Plans for mobile profile comparison.
5. Open ?demo=1, turn holidays off, then return to the personal calendar: its holidays remain enabled. A fresh browser without the synthetic session shows Sign in beside the locale picker.
