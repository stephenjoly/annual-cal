# Annual Cal interface

The approved reference is a physical wall planner with a single uninterrupted year sheet. Use the calendar itself as the dominant visual element. Keep a compact navigation bar, modest side margins and a Year / Month / Week switch. Month labels and numbered headers stay visible as the sheet scrolls.

An off-white surface and fine grid lines keep empty dates quiet. Color is reserved for a single category on each day: sage Personal, muted blue Work, apricot Travel, lavender Family, and dusty rose Celebrations. Past dates are dark gray, today has an outline, and unavailable dates have no interactive control.

A short label wraps inside each date. The day editor opens as a centered modal over a dimmed calendar in Year, Month and Week views, including on phones. It is up to 440px wide, keeps at least 16px of space from the viewport edges, and scrolls internally on short screens. It holds the full date, category, label and optional longer note. The same labels and category names are available to keyboard and screen-reader users.

The editor focuses the label on opening, keeps keyboard focus inside the modal, and returns focus to the selected date on closing. Save day and Clear day persist changes. Cancel, the close button, Escape and clicks outside the modal discard the draft; clicks on its interior spacing leave it open. A failed save keeps the draft and error message in the modal.
