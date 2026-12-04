# Finance app (`apps/finance/`)

This folder is the Finance Worker, deployed as `timothy-finance-app` at `finance.timothystl.org`
behind Cloudflare Access. Release process: [OPERATIONS](../../docs/OPERATIONS.md). How the pieces fit:
[ARCHITECTURE](../../docs/ARCHITECTURE.md). Who owns which data: [DATA-OWNERSHIP](../../docs/DATA-OWNERSHIP.md).

The version label in `version.js` (`0.1.0-alpha.1`, reset September 24, 2026) is a release label only.
It is not a statement that Finance is unfinished or synthetic.

## What Finance does today

The sidebar is defined in `parity-manifest.js` and every page listed there is live (none is a
placeholder). Each section is also gated by the viewer's role and permission, checked on the server
(`connect-role-client.js`, `roleCanAccessSection`).

| Section | Pages (summary) | Where its data lives |
| --- | --- | --- |
| Financial Health, Charts, Board packet | Summary and detail, revenue and expense mix, cash and reserve, giving pace and concentration, packet builder and print, a per-person "final report" list (Add to final report on each report) and a saved monthly cover-letter template | Reads Finance reports plus Giving totals from Connect |
| Gift Entry | Enter a batch, Transactions, Online giving, Funds, Reconciliation to bank, Batch reports, online form settings | Connect (relayed; Finance stores nothing) |
| Giving, Giving reports, Donor letters | Council report, trends, year over year, pledges, what-if, campaign capacity (extra giving a capital campaign could raise, from the household bands, totals only, with free Census income figures for admin-chosen ZIP codes), statements, bands, nudges, letters and receipts | Connect (relayed) |
| Church Report, Balance Sheet, Daycare Report, Chart of Accounts | Overview, detail, multi-year trends, imports, daycare entries and allocation, account layout and board categories, Access and roles view | Finance database |
| Commercial Property | Operating results, rent roll, receivables, bank rec, reserves, capital, valuation, forecast, debt, acquisition model | Finance database |
| Facilities | Assets, service history, preventive maintenance, capital projects, files (private storage) | Finance database and private R2 bucket |
| Gym rental income (under Facilities) | Invoiced, paid and overdue totals | Read live from Website Admin; Finance stores nothing |
| Budget | Native Budget planner, Scenarios, Multi-year forecast | Finance database (budget plan, scenarios) |
| Compensation | Planner, Benefits and taxes, Benchmarks, Rates and ranges, Council report | Finance database (`finance_settings` rows and compensation tables) |
| Tuition Aid | Overview, Planner, Past years, Settings | Finance database (`tuition_*` tables) |
| QuickBooks | Sync status, Transactions, Expense drill-down, Vendor spend, Exceptions, Import history | Finance's own QuickBooks connection |
| Data and Imports | Connections, every importer with its last run, classification and policy | Finance database |
| Payroll (admin only) | Run payroll, Staff entry, Import from MDO, Email and print, History | Relayed to Website Admin |
| HR and Staff (admin only) | Directory, org chart, reviews, checks, trainings, policies, benefits, volunteer screening | Finance database |

The Giving council report (and the Council brief, Reserves and Giving outlook pages, which read the same board) takes each line's actual, budget and year-end projection from the Budget planner (QuickBooks imports plus typed corrections), matched to Breeze funds by account number; households, concentration, how gifts arrive and the same-date comparison stay gift-based, and funds with no planner line show recorded gifts (marked *). See `apps/finance/council-planner-figures.js`.

Nudges and next steps group givers as rare (start giving), irregular (automate at their average gift, no guessed increase), regular (a gift a month or more; the weekly increase steps up with what they give, in bands staff edit in place on the page, with the numbers redrawing as they type and Save keeping them — the defaults are +$10, +$25, +$45, +$50 and +$75 from $0, $25, $75, $150 and $300 a week) and large annual gifts such as retirement distributions. Connect computes the groups, for member households only (an active member, or a household with one); Funds sharing a leading account code (every `40085` fund) count as one fund there, and the fund picker lists them once. Members who are not giving this year are listed separately (gave last year but not this year, and no gift in two years), and members who are not in a household are flagged. The page also gives a planning estimate for regular givers from two editable numbers (a weekly increase, default $25, and the share who say yes); it recalculates when you press Show. A household placed in the wrong group can be moved by hand (Giving edit) and stays there until set back to automatic; Connect keeps that. Finance falls back to the older single ladder when Connect has not yet been updated.

In Tuition Aid each student carries their grade for the current school year (Settings › Current school year starts); later years are projected one grade a year. Change grade on a planner row corrects one student. Advancing the current school year at rollover moves every student's recorded grade by the same number of years in the same save (moving it back reverses that), so nobody is left a grade behind.

A separate familiar accounting layout is served at `/accounting` (see ARCHITECTURE).

## What still relays to other apps

- Connect (`CONNECT_SERVICE`): who is signed in and their role, every Giving read and write, the
  board and Giving-mixed reports, Tuition Aid's link-a-person search, and the myMDO daycare syncs
  until Finance holds those connection settings.
- Website Admin (`PAYROLL_SERVICE`): payroll and gym rental income.
- Council Giving access is aggregate and anonymous only; Gift Entry is refused to totals-only access.

## Known limitations

- Some overview cards and the preview endpoints (`/api/v1/summary`, `/api/v1/connect-giving-preview`)
  can fall back to a labeled synthetic fixture when a live read fails. The production database holds
  no synthetic rows, so such a card shows "unavailable". Fixtures (`fixtures/`) are for local testing only.
- Role checks need Connect. If Connect is unreachable, protected pages and saves are refused.
  A historical cached role cannot restore revoked permissions during an outage.
- A stored QuickBooks token or past sync does not prove the connection works today. Confirm it on
  the QuickBooks page (an admin connects and syncs there).
- The off-by-default native writers (`budget-plan-save-v1`, the property `*-entry-v1` routes,
  `compensation-plan-save-v1`, `compensation-council-draft-save-v1`, CSV/XLSX import writers) are
  gated by flags and are not the live save paths. Do not enable them without a data decision: they
  use parallel models that would conflict with the live records.
- Release workflows and wrangler config still carry older "do not dispatch without approval" and
  "not yet created" comments; they are superseded by [AGENTS.md](../../AGENTS.md).

## Folder map

- `shell.js`: Worker entry, routing, role checks, security headers. `route-manifest.js` is the
  closed list of routes, methods, data sources and read budgets (unknown paths return 404).
- `*-pages.js`, `shell-layout.js`: server-rendered pages. `*-client.js`: calls to Connect or Website.
- `*-service.js`, `accounting/`: Finance's own reads, writes and report logic. `accounting/` is
  Finance's copy of Connect's accounting handlers (forked September 29, 2026); change it here, not in Connect.
- `local-contract-reads.js`: answers accounting contracts from Finance's database instead of calling Connect.
- `planner/`, `tuition-planner/`: the two browser bundles. After editing either, run
  `node apps/finance/planner/build.mjs` or `node apps/finance/tuition-planner/build.mjs` and commit the
  generated bundle (a test fails when it is stale).
- `quickbooks-*.js`: QuickBooks connection, sync, sync backups, transactions.
- `migrations/`: Finance D1 migrations; `finance-owned-schema.js` creates the later tables on first use.
- `migration/`: copy-and-verify tooling used for the accounting data move.
- `fixtures/`: synthetic test data; applied by hand, never as a migration, never to production.

### Mission alignment, staff time and presenting the budget

The Budget planner also shows two columns from this work: **% of total** (each subcategory's total
as a share of all revenue or all expenses, each line as a share of its own subcategory, on the Plan
year) and **Value** (the line's End(s) from Line items by End; staff pay and benefit lines say they
follow staff time). Both are in the print sheet and the CSV export, and can be hidden like any column. A print sheet that includes Value prints landscape so the mission labels fit.

Five Budget pages read the proposed plan (connect.finance-budget-builder.v1) by the church's four
Ends: Welcome (acceptance), Receive (worship), Grow (Christian education) and Go (outreach).

- **Line items by End** (admin only). Each expense line serves one End, is split by percent, or is
  spread like the rest of the budget (shared costs follow everything aligned directly, staff time
  included). Presets: even quarters, the church's building-use split, and last year's split. A short
  reason travels with each split to the Mission report. Unaligned dollars are always shown. In the
  Percent view an admin can type straight into the Welcome/Receive/Grow/Go cells and save every
  changed row at once; only rows that changed are written, and each keeps its reason.
- **Staff time** (admin only, because it sits beside compensation). Each role links its existing
  salary and benefit lines; that cost is counted once, through the person's time. Time is one
  allocation per person (`alloc`: basis points on budget lines, on shared administration, and
  straight to an End when not tied to a line), entered two ways that stay in step: **Percent by
  budget line**, or **Build from a typical week** (activities with hours and optional "weeks a year",
  each pointed at a budget line, shared administration or an End; hours ÷ the person's weekly hours
  give the percentages). Saving percentages rescales the week's activities to match; saving a week
  recomputes the percentages. Time on a line carries that share of the person's cost to the line
  (shown on Line items by End as the line's staff cost, combined with its direct budget) and then
  follows the line's split to the Ends. Shared administration is spread by an editable rule
  (`adminRule`, overridable per person): in proportion to the person's other time (default), like
  the whole budget, by the building-use preset, or a fixed split. Time left unallocated shows as not
  yet aligned; a person over 100% is flagged and only 100% of their cost is counted, and saves over
  100% are refused. Staff time can also be set from a line's panel on Line items by End.
  A line belongs to one role, and a line split on Line items by End cannot be linked. Templates cover
  pastor, educator, musician, office and building care.
  "Bring in staff from the compensation planner" reads the planner's roster (as the signed-in admin,
  projected for the budget year; workers paid from another budget are left out) and adds a role per
  person with their position and usual hours, linking the budget line whose path or name holds the
  worker's account code. Shared benefit lines (health, pension, disability, FICA) are pooled and
  divided by each person's projected benefits in the planner, stored only as a share in basis
  points; dollars always come from the budget plan. Refreshing keeps time; a person no longer
  in the planner is flagged, not removed. Roles hidden from council stay out of council's per-role pies.
  Each ministry line can also name who leads it (responsibility only: no pay or time moves). Earlier
  saves (a quick split by End plus `lineTime`) are read as an allocation: the line entries, with the
  quick split scaled to the remaining time as time straight to the Ends.
- **Staff cost share** (on Staff time and the Mission report): church staff salaries and benefits as a
  share of all expenses and of church expenses with Mother's Day Out set aside, pay versus benefits,
  the base-year budget's shares, and all payroll including Mother's Day Out staff.
- **Mission report** (anyone who sees the budget). Pies for the whole budget, staff time, programs
  and each role (percent only, no pay by person), the table, who leads each line and the budget each
  person oversees by End, and the reasons for shared lines.
- **Council brief** and **Policy checklist** (anyone who sees the budget; admins edit the settings).
  The brief answers four questions from live figures only: will the budget work (the plan's net, and
  the net if the offering line falls to this year's giving projection from the giving report;
  giving above the plan is never counted), do we have a cushion (free funds from the balance sheet's
  lay position, the same figure as Balance Sheet › Position, in months of planned expenses against
  the reserve target, and projected to the end of the budget year), are we spending as intended
  (shares by End against a target mix, and church staff compensation against a draft cap), and how
  healthy is the congregation (giving households, year-to-date giving and concentration, totals
  only). A missing source is said plainly, never shown as $0. The checklist runs the Policy Manual
  checks (§2.2, §3.1–§3.7 and the draft compensation cap). Settings (reserve months, cap, target
  mix, offering line, proposal due date, the decisions list) are saved with the year's mission
  alignment record as `brief`.
- **Reserves** and **Giving scenarios** (anyone who sees the budget). Reserves shows what the
  church holds (bank accounts and investment groups), the funnel down to free funds, reserve coverage
  in months with and without Mother's Day Out, what the plan does to free funds by the end of the
  budget year, and debt against property at book. Giving scenarios replaces the offering line with
  this year's projection, this year's giving at last year's pattern, and a chosen percent change,
  then shows each one's net and free funds, what closing the gap would take, and giving health. Both
  take what-ifs through a GET form (nothing is saved) and share the Council brief's settings.
- **People & Pay** (only roles allowed to see compensation: admin, council, compensation; it names
  each role's planned pay). Staff overview from each role's linked salary lines, raises against a
  cost-of-living adjustment measured from this year's projection or budget, the draft compensation
  cap under four definitions (salaries only; plus linked benefits; plus every benefit and payroll
  line; plus Mother's Day Out payroll) against the whole budget and church-only expenses, and
  benefit-line increases over a flag threshold. The chosen definition, base, cap and COLA settings
  save with the Council brief's (`brief-pay`), and the brief and Policy checklist use them.
- **Income & Spending** (anyone who sees the budget). Income by source (offering line, Mother's Day
  Out tuition, then board revenue categories) and spending by class (committed and flexible staff,
  fixed and flexible operations, ministry lines, Mother's Day Out), what is committed before
  ministry and what income is left for it, shares by End against the target mix with where each
  End's dollars come from, and a filterable line explorer. Whole budget or church only is a GET
  choice. Staff are shown only as committed and flexible totals. Admins set flexible roles and move
  lines between fixed, flexible and ministry (`brief-classes`; property, insurance, utilities and
  capital default to fixed).
- **District support** (anyone who sees the budget; admins enter counts and benchmarks). The plan's
  District & Synod lines against the Missouri District, the 29-district combined average, the median
  and average district and the lowest/highest district, per congregation and per baptized and confirmed
  member (Timothy's member counts are totals entered each year), with a range bar for each measure.
- **For the congregation** (anyone who sees the budget; admins edit the slide words). Print-ready
  slides: cents of every dollar by End, where income comes from and where it goes against this
  year's budget, and how the budget has changed since 2022. By default the page shows both views (a switch picks *All slides*, *Whole budget* or *Donor dollars*). The donor view sets Mother's Day Out
  aside (its board category or name, and its tuition, since tuition pays for it) and shows gifts
  (the Donor and Restricted income categories), the other income that supports ministry including
  Mother's Day Out's net, where ministry spending goes, and the cents of each gift dollar per area.
- **Trends** (anyone who sees the budget). Income and expenses by year since 2022 (selectable):
  QuickBooks actuals for closed years from connect.finance-chart-of-accounts.v1, the planner's
  projection for the base year and the proposed plan, by board category and, optionally, each line.

Saved per year in `finance_settings` under `finance_mission_alignment_<year>` (version 2). The first
version saved on November 13, 2026 is read and converted in memory; the next save stores version 2.
Every save is one change, checked against the page's revision and written with an atomic
compare-and-swap. No payroll amounts or personnel records are copied.
