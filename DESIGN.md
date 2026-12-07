# Annual Cal interface

The approved reference is a physical wall planner with a single uninterrupted year sheet. Use the calendar itself as the dominant visual element. Keep a compact navigation bar, modest side margins and a Year / Month / Week switch. Month labels and numbered headers stay visible as the sheet scrolls.

The top-right locale picker sits beside Sign in or the account control and defaults to Ontario, Canada. It offers a country and, where supported, a province, state or region, plus an option to turn holidays off.

An off-white surface and fine grid lines keep empty dates quiet. Cell fills are reserved for a single category on each day: sage Personal, muted blue Work, apricot Travel, lavender Family, and dusty rose Celebrations. Past dates are dark gray, today has an outline, and unavailable dates have no interactive control.

Holidays follow the active annual plan year immediately when switching plans. Locale preferences stay on the device, independently for demo mode.

Holidays use a subtle warm-terracotta bar along the bottom edge of matching dates in Year, Month and Week views. Hovering over the bar or focusing the date with the keyboard shows a floating tooltip with the holiday names. Month and Week cells also carry a quiet holiday caption at the bottom. Screen-reader date labels include the holiday names, and the legend includes the holiday bar while holidays are enabled.

A short label wraps inside each date. The day editor opens as a centered modal over a dimmed calendar in Year, Month and Week views, including on phones. It is up to 440px wide, keeps at least 16px of space from the viewport edges, and scrolls internally on short screens. It holds the full date, category, label and optional longer note. On holiday dates, a read-only holiday indicator below the date makes holidays visible on tap without changing editable entry fields. The same labels and category names are available to keyboard and screen-reader users.

The editor focuses the label on opening, keeps keyboard focus inside the modal, and returns focus to the selected date on closing. Save day and Clear day persist changes. Cancel, the close button, Escape and clicks outside the modal discard the draft; clicks on its interior spacing leave it open. A failed save keeps the draft and error message in the modal.

Account surfaces preserve the calm wall-planner style: off-white `#f7f7f2` ground, `#fbfbf7` paper, hairline `--line` borders, sage-forest `#435a3d` primary actions and quiet `#805146` destructive actions. Focus-visible rings use `2px solid #435d46`. Calendar and Plans header tabs use an active underline; the account control truncates long names on narrow screens.

The calendar defaults to the current year. Signed-in users see their last-viewed annual plan with a heading-sized year switcher. Its keyboard-operable popover lists every existing plan, with entry counts and an active checkmark; create actions offer only the current and next year (2026 / 2027 during 2026). Older plans stay accessible after rollover.

Sign-in uses a centered 416px paper card with a 14px radius, hairline border, soft offset shadow and a lightly blurred backdrop. A quiet close button sits in the top-right corner so the centered sage calendar mark, Annual Cal wordmark and one-line subtitle stay optically centered. Below it come a full-width warm-neutral Continue with Google button with the official four-color mark, a hairline "Or" divider, and the passwordless email form with a full-width sage primary button. There are no password fields or extra providers. Google receives initial focus when enabled, otherwise the email field, Continue without signing in, or the Close fallback. Provider errors appear as an alert under the header. The email-sent state swaps the form for a soft sage check emblem, "Check your email", Done and Use a different email. The standalone magic-link confirmation page reuses the same card, mark and check emblem. Initial account loading is quiet; plan loading and retryable failures appear above the sheet. Saves disable editor dismissal while pending and preserve the draft on failure.

First sign-in offers optional local carry-over before a two-step Welcome / Choose year carousel. Year choices sit side by side on desktop and stack on phones. Skipping carry-over never immediately deletes local entries. Profile / Manage Plans uses a centered 680px layout, one account card and simple plan rows. Deletion requires a focused confirmation dialog that names the year and saved-day count, with specific copy for empty plans.

At 900px and 540px, spacing contracts, controls wrap, and touch targets expand. Only the calendar sheet scrolls horizontally; dialogs retain viewport margins and internal scrolling. Demo mode remains visibly identified and isolated from account UI.
