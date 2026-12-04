// Council report figures from the Budget planner. Connect's giving board counts gifts recorded in
// Breeze, but the council reads its actuals, budgets and year-end projections from the Budget
// planner: the QuickBooks imports plus every correction typed into it (Andrew keeps the planner as
// the accurate record). This overlays those figures onto the board, line by line, matched on the
// account number a Breeze fund shares with a planner line ("40085 General Fund" ↔ "40085 Sunday
// Offering"). Gift-only figures stay gift-based: households, concentration, how gifts arrive, and
// the "same date last year" comparison, which the planner cannot answer.
//
// Pure: (board, builder, today) → a new board. A fund with no planner line keeps its recorded
// gifts and is marked source 'gifts'; a planner income line with no Breeze fund joins the category
// its neighbors (same two leading digits) belong to; when several funds share one account number
// the account's figures are shown once, on the General Fund one if any, else the largest.

const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const codeOf = (name) => (String(name || '').trim().match(/^(\d{4,6})\b/) || [])[1] || null;
const lastSegment = (path) => String(path || '').split(':').filter(Boolean).pop()?.trim() || '';
const isLeap = (y) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;

// The real as-of date: today while the chosen month is still running, else that month's last day.
export function councilAsOf(year, throughMonth, today) {
  const [ty, tm, td] = String(today).split('-').map(Number);
  const last = throughMonth === 2 && isLeap(year) ? 29 : MONTH_DAYS[throughMonth - 1];
  const day = ty === year && tm === throughMonth ? Math.min(td, last) : last;
  return { iso: `${year}-${String(throughMonth).padStart(2, '0')}-${String(day).padStart(2, '0')}`, label: `${MONTHS[throughMonth - 1]} ${day}, ${year}`, fraction: day / last };
}

// Share of a year's budget that should have come in by the as-of date, following last year's
// month-by-month pattern (an even split when there is no pattern). Same rule as Connect's
// spreadBudgetYtd.
export function budgetShare(priorMonthly, throughMonth, fraction) {
  const monthly = Array.isArray(priorMonthly) ? priorMonthly.map((v) => Number(v) || 0) : [];
  const total = monthly.reduce((s, v) => s + v, 0);
  const tm = Math.min(12, Math.max(1, throughMonth || 12));
  if (total > 0) {
    let cum = 0;
    for (let i = 0; i < tm - 1; i += 1) cum += monthly[i] || 0;
    cum += (monthly[tm - 1] || 0) * fraction;
    return cum / total;
  }
  return (tm - 1 + fraction) / 12;
}

// Planner income lines summed per account number.
function plannerByCode(builder) {
  const out = new Map();
  for (const l of builder?.lines || []) {
    if (l.classification !== 'Income') continue;
    const code = codeOf(l.name) || codeOf(lastSegment(l.category));
    if (!code) continue;
    const cur = out.get(code) || { code, name: l.name || lastSegment(l.category), actual: 0, budget: null, prior: null, projected: 0 };
    cur.actual += l.baseActualCents || 0;
    if (l.baseBudgetCents != null) cur.budget = (cur.budget || 0) + l.baseBudgetCents;
    if (l.priorActualCents != null) cur.prior = (cur.prior || 0) + l.priorActualCents;
    cur.projected += l.projectedCents ?? l.baseActualCents ?? 0;
    out.set(code, cur);
  }
  return out;
}

export function applyPlannerFigures(board, builder, today) {
  if (!board?.categories || !Array.isArray(builder?.lines) || builder.baseYear !== board.year) return board;
  const planner = plannerByCode(builder);
  const asOf = councilAsOf(board.year, board.through_month, today);
  const catKeys = Object.keys(board.categories).filter((k) => k !== 'all');

  // Which fund carries each account number's figures.
  const allFunds = catKeys.flatMap((k) => (board.categories[k].funds || []).map((f) => ({ ...f, category: f.category || k })));
  const carrier = new Map();
  for (const f of allFunds) {
    const code = codeOf(f.name);
    if (!code || !planner.has(code)) continue;
    const cur = carrier.get(code);
    const better = !cur || (f.category === 'general' && cur.category !== 'general')
      || (f.category === cur.category && (f.actual_cents || 0) > (cur.actual_cents || 0))
      || (cur.category !== 'general' && f.category !== 'general' && (f.actual_cents || 0) > (cur.actual_cents || 0));
    if (better) carrier.set(code, f);
  }
  // A planner line with no Breeze fund goes where its two-digit group's funds go.
  const groupCat = new Map();
  for (const f of allFunds) {
    const code = codeOf(f.name);
    if (code && !groupCat.has(code.slice(0, 2))) groupCat.set(code.slice(0, 2), f.category);
  }

  const categories = { ...board.categories };
  for (const key of catKeys) {
    const g = board.categories[key];
    const share = budgetShare(g.monthly?.prior, board.through_month, asOf.fraction);
    const giftRatio = (g.given_ytd_cents || 0) > 0 ? (g.projection_cents || 0) / g.given_ytd_cents : 1;
    const funds = (g.funds || []).map((f) => {
      const code = codeOf(f.name);
      const line = code ? planner.get(code) : null;
      if (!line) {
        return { ...f, source: 'gifts', prior_cents: null, budget_ytd_cents: null, variance_cents: null, annual_budget_cents: null, projected_cents: Math.round((f.actual_cents || 0) * giftRatio) };
      }
      if (carrier.get(code)?.name !== f.name) {
        return { ...f, source: 'counted_elsewhere', counted_in: carrier.get(code).name, actual_cents: null, prior_cents: null, budget_ytd_cents: null, variance_cents: null, annual_budget_cents: null, projected_cents: 0 };
      }
      return plannerRow(f, line, share);
    });
    for (const line of planner.values()) {
      if (carrier.has(line.code) || groupCat.get(line.code.slice(0, 2)) !== key) continue;
      if (!line.actual && !line.budget && !line.prior) continue;
      funds.push(plannerRow({ name: line.name, category: key }, line, share));
    }
    const sum = (k) => funds.reduce((s, f) => s + (f[k] || 0), 0);
    const anyBudget = funds.some((f) => f.annual_budget_cents != null);
    const anyPrior = funds.some((f) => f.prior_cents != null);
    const actual = sum('actual_cents');
    const annual = anyBudget ? sum('annual_budget_cents') : null;
    const budgetYtd = anyBudget ? sum('budget_ytd_cents') : null;
    const projected = sum('projected_cents');
    categories[key] = {
      ...g,
      funds,
      fund_count: funds.filter((f) => f.source !== 'counted_elsewhere').length,
      gifts_ytd_cents: g.given_ytd_cents,
      gifts_prior_cents: g.given_ytd_prior_cents,
      gifts_delta_pct: g.given_ytd_delta_pct,
      given_ytd_cents: actual,
      given_ytd_prior_cents: anyPrior ? sum('prior_cents') : null,
      annual_budget_cents: annual,
      budget_ytd_cents: budgetYtd,
      budget_variance_cents: budgetYtd == null ? null : actual - budgetYtd,
      budget_variance_pct: budgetYtd ? +(((actual - budgetYtd) / budgetYtd) * 100).toFixed(1) : null,
      has_budget: Boolean(annual),
      projection_cents: projected,
      projection_vs_budget_cents: annual ? projected - annual : null,
      planner_applied: true,
    };
  }
  const all = board.categories.all;
  if (all) {
    const parts = catKeys.map((k) => categories[k]);
    const total = (k) => parts.reduce((s, c) => s + (c[k] || 0), 0);
    const anyBudget = parts.some((c) => c.annual_budget_cents != null);
    const actual = total('given_ytd_cents');
    const budgetYtd = anyBudget ? total('budget_ytd_cents') : null;
    const annual = anyBudget ? total('annual_budget_cents') : null;
    categories.all = {
      ...all,
      funds: parts.flatMap((c) => c.funds),
      gifts_ytd_cents: all.given_ytd_cents,
      gifts_prior_cents: all.given_ytd_prior_cents,
      gifts_delta_pct: all.given_ytd_delta_pct,
      given_ytd_cents: actual,
      given_ytd_prior_cents: parts.some((c) => c.given_ytd_prior_cents != null) ? total('given_ytd_prior_cents') : null,
      annual_budget_cents: annual,
      budget_ytd_cents: budgetYtd,
      budget_variance_cents: budgetYtd == null ? null : actual - budgetYtd,
      budget_variance_pct: budgetYtd ? +(((actual - budgetYtd) / budgetYtd) * 100).toFixed(1) : null,
      has_budget: Boolean(annual),
      projection_cents: total('projection_cents'),
      projection_vs_budget_cents: annual ? total('projection_cents') - annual : null,
      planner_applied: true,
    };
  }
  return { ...board, categories, funds: categories.all?.funds || board.funds, as_of: asOf.iso, as_of_label: asOf.label, through_label: `Through ${asOf.label}`, planner_applied: true };
}

// Gifts recorded this year and at the same date last year. Once the planner's figures are laid
// over a board, given_ytd_* are the planner's (and the prior one is last year's full year), so a
// same-date comparison has to use the gift figures kept alongside.
export function sameDateGifts(g) {
  if (!g) return { now: 0, prior: 0 };
  return g.planner_applied
    ? { now: g.gifts_ytd_cents || 0, prior: g.gifts_prior_cents || 0 }
    : { now: g.given_ytd_cents || 0, prior: g.given_ytd_prior_cents || 0 };
}

function plannerRow(f, line, share) {
  const budgetYtd = line.budget == null ? null : Math.round(line.budget * share);
  return {
    ...f,
    source: 'planner',
    planner_name: line.name,
    gifts_cents: f.actual_cents ?? null,
    actual_cents: line.actual,
    prior_cents: line.prior,
    annual_budget_cents: line.budget,
    budget_ytd_cents: budgetYtd,
    variance_cents: budgetYtd == null ? null : line.actual - budgetYtd,
    projected_cents: line.projected,
  };
}
