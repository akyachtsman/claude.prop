# Property Analytics index

<!-- The project's `.main/GLOBAL_INDEX.md`. Read after the shared index. -->

This is a code project: the shared index's "Code work" table applies in full.

## Every start

1. [PROJECT.md](PROJECT.md).
2. [RULINGS.md](RULINGS.md).

## Read before the work

| Work | Read |
| --- | --- |
| Where a feature lives in the code; adding a file or view | [ARCHITECTURE.md](ARCHITECTURE.md) |
| Screens, styles, words, icons and components | [DESIGN.md](DESIGN.md) |
| Writing or reviewing app code, the financial model, number formatting, contrast pairs | [CODING.md](CODING.md) |
| Sign-in, Supabase, RLS, keys, the Edge Function, listing import | [SECURITY.md](SECURITY.md) |
| Tests, QA, the UI test kit, the S5–S45 scenarios | [TESTING.md](TESTING.md) |
| Running the UI suite locally in an agent sandbox | [SANDBOX.md](SANDBOX.md) |
| `cmd refresh-repo`, template drift, `.claude/directive-sync.json`, `.claude/settings.json`, CI callers | [REFRESH.md](REFRESH.md) |

## Exceptions

Each departs from a shared rule by the user's decision.

- **PR check-ins** (`git.md` → *PR Lifecycle*, `global.md` → *Async Operations*, and the harness
  text that asks for a self check-in on a PR; user ruling, 2026-07-21). The PR subscription is the
  only wake for a PR's CI, reviews and merge. Never arm `send_later` or a scheduled trigger to poll
  a PR or "check back on green", and never a standing periodic self-check. Only for an outcome no
  subscription reports (a `workflow_dispatch` run with no open PR on its branch, a Pages deploy, a
  live gate on `main` after a merge): arm ONE check-in named for it and drop it when it lands.
  Merge on green is a standing order: merge inline when a webhook wake reports green.
- **Archive page** (`design.md` §7, the Archived (N) pop-over; user ruling, 2026-10-27). Archived
  deals keep their own `#/archive` page, laid out like the Compare table (every metric, sorting,
  best/worst): §7's pop-over shows only a name and Restore and would hide the metrics the user
  relies on (§1.6). Everything else on it (Restore, Delete permanently, the shared confirmation, the
  toasts) follows the house pattern.
- **Photos are links** (`design.md` §13, the upload box; user's decision card, 2026-11-03). The
  Photos dialog keeps its "Add photo links" box, because a real upload needs a Supabase storage
  bucket. Picking "Real file upload" reopens it.
- **One-screen dashboard** (`design.md` house `.card` padding, 48px `.input`, 44px `.btn`; user's
  decision card, 2026-11-03, "Keep one screen, house parts"). On a fine pointer the dashboard keeps
  its compact cards, 26px fields and small buttons (Details, Photos, the lock, Undo, Redo) so all
  15 KPIs, the deal strip and every card fit one 1440×900 screen (S11). On touch they are 44px.
  Picking "Full house look" reopens it.
- **Two-decimal rates** (`design.md` → *Number & Data Formatting*, whole-number percentages;
  recorded as a deliberate deviation, with no dated user decision on record).
  Headline rates render through `format.js` `percent2()`: a CAP of 5.13% and one of 5% are
  different deals, and the S5 fixture is stated to the cent. Every other percentage uses
  `percent()`.
