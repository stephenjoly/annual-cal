# Annual Cal interface

The approved reference is a physical wall planner with a single uninterrupted year sheet. Use the calendar itself as the dominant visual element. Keep a compact navigation bar, modest side margins and a Year / Month / Week switch. Month labels and numbered headers stay visible as the sheet scrolls.

An off-white surface and fine grid lines keep empty dates quiet. Color is reserved for a single category on each day: sage Personal, muted blue Work, apricot Travel, lavender Family, and dusty rose Celebrations. Past dates are dark gray, today has an outline, and unavailable dates have no interactive control.

A short label wraps inside each date. The day editor opens as a centered modal over a dimmed calendar in Year, Month and Week views, including on phones. It is up to 440px wide, keeps at least 16px of space from the viewport edges, and scrolls internally on short screens. It holds the full date, category, label and optional longer note. The same labels and category names are available to keyboard and screen-reader users.

The editor focuses the label on opening, keeps keyboard focus inside the modal, and returns focus to the selected date on closing. Save day and Clear day persist changes. Cancel, the close button, Escape and clicks outside the modal discard the draft; clicks on its interior spacing leave it open. A failed save keeps the draft and error message in the modal.

Account surfaces preserve the calm wall-planner style: off-white `#f7f7f2` ground, `#fbfbf7` paper, hairline `--line` borders, sage-forest `#435a3d` primary actions and quiet `#805146` destructive actions. Focus-visible rings use `2px solid #435d46`. Calendar and Plans header tabs use an active underline; the account control truncates long names on narrow screens.

The calendar defaults to the current year. Signed-in users see their last-viewed annual plan with a heading-sized year switcher. Its keyboard-operable popover lists every existing plan, with entry counts and an active checkmark; create actions offer only the current and next year (2026 / 2027 during 2026). Older plans stay accessible after rollover.

Sign-in uses a centered paper dialog matching the day editor. Google receives initial focus when enabled, otherwise the email field or Close fallback. Email-link confirmation and provider errors stay inside the dialog. Initial account loading is quiet; plan loading and retryable failures appear above the sheet. Saves disable editor dismissal while pending and preserve the draft on failure.

First sign-in offers optional local carry-over before a two-step Welcome / Choose year carousel. Year choices sit side by side on desktop and stack on phones. Skipping carry-over never immediately deletes local entries. Profile / Manage Plans uses a centered 680px layout, one account card and simple plan rows. Deletion requires a focused confirmation dialog that names the year and saved-day count, with specific copy for empty plans.

At 900px and 540px, spacing contracts, controls wrap, and touch targets expand. Only the calendar sheet scrolls horizontally; dialogs retain viewport margins and internal scrolling. Demo mode remains visibly identified and isolated from account UI.
