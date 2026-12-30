# Property Analytics rulings

<!-- Read at every start. The user's standing rulings, the rule alone. Departures from a
     shared rule are under "Exceptions" in GLOBAL_INDEX.md; the Opus-start list is in PROJECT.md. -->

- **Palette** (2026-10-25). The project keeps its own colours and fonts, "Banker Navy"
  (approved 2026-07-14, `specs/property-dashboard/design.md`).
- **Login gate** (2026-07-16). The whole app is behind an email + password sign-in. Logged out
  shows only the sign-in wall; the app and all data need a Supabase session. One exception (user's decision card, 2026-12-28,
  "Link you can switch off"): a report's link, `#/shared/<token>`, opens that one frozen report ([SECURITY.md](SECURITY.md)).
  New accounts are closed for now (user's decision card, 2026-12-28, "Close sign-ups"); they reopen when the app is sold to others.
- **Local browser runs** (2026-10-15). No `PW_EXECUTABLE` hatch in the kit config. The one way to
  use the sandbox's Chromium is a git-excluded local wrapper config ([SANDBOX.md](SANDBOX.md)).
- **Targets** (2026-12-25). Listing import is allowed for the Targets page only. Listings arrive weekly from the LoopNet and Crexi alert emails, read outside
  this repo. No software opens, clicks or searches LoopNet, signed in or not: its terms forbid it.
- **Roadmap** (2026-12-28). Off hold: a sale or refinance in a chosen year, loan quotes side by side, more
  than four tenants, a printable report or share link, reading rent rolls and offering memorandums,
  outside comps. The rest stays on hold.
