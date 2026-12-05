# Annual Cal interface

The approved reference is a physical wall planner with a single uninterrupted year sheet. Use the calendar itself as the dominant visual element. Keep a compact navigation bar, modest side margins and a Year / Month / Week switch. Month labels and numbered headers stay visible as the sheet scrolls.

The top-right locale picker sits beside Sign in and defaults to Ontario, Canada. It offers a country and, where supported, a province, state or region, plus an option to turn holidays off.

An off-white surface and fine grid lines keep empty dates quiet. Cell fills are reserved for a single category on each day: sage Personal, muted blue Work, apricot Travel, lavender Family, and dusty rose Celebrations. Past dates are dark gray, today has an outline, and unavailable dates have no interactive control.

Holidays use a subtle warm-terracotta bar along the bottom edge of matching dates in Year, Month and Week views. Hovering over the bar or focusing the date with the keyboard shows a floating tooltip with the holiday names. Month and Week cells also carry a quiet holiday caption at the bottom. Screen-reader date labels include the holiday names, and the legend includes the holiday bar while holidays are enabled.

A short label wraps inside each date. The day editor opens as a centered modal over a dimmed calendar in Year, Month and Week views, including on phones. It is up to 440px wide, keeps at least 16px of space from the viewport edges, and scrolls internally on short screens. It holds the full date, category, label and optional longer note. On holiday dates, a read-only holiday indicator below the date makes holidays visible on tap without changing editable entry fields. The same labels and category names are available to keyboard and screen-reader users.

The editor focuses the label on opening, keeps keyboard focus inside the modal, and returns focus to the selected date on closing. Save day and Clear day persist changes. Cancel, the close button, Escape and clicks outside the modal discard the draft; clicks on its interior spacing leave it open. A failed save keeps the draft and error message in the modal.
