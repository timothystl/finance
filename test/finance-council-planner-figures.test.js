import { describe, expect, it } from 'vitest';
import { applyPlannerFigures, budgetShare, councilAsOf, sameDateGifts } from '../apps/finance/council-planner-figures.js';
import { renderCouncilReportPage, renderCouncilEmailHtml } from '../apps/finance/council-report-pages.js';

const even = new Array(12).fill(100);

function board() {
  const general = {
    key: 'general', label: 'General Fund', hh_label: 'Giving households', households: 120, households_prior: 126,
    avg_per_household_cents: 300000, given_ytd_cents: 36000000, given_ytd_prior_cents: 39000000, given_ytd_delta_pct: -7.7,
    projection_cents: 39000000, annual_budget_cents: 42500000, budget_ytd_cents: 39000000, budget_variance_cents: -3000000,
    monthly: { current: even, prior: even }, method_mix: [], concentration: { segments: [], top10_pct: 30, half_households: 20 },
    funds: [{ name: '40085 General Fund', category: 'general', actual_cents: 36000000, prior_cents: 39000000 }],
  };
  const restricted = {
    key: 'restricted', label: 'Restricted & designated', hh_label: 'Households', households: 40, households_prior: 40,
    avg_per_household_cents: 10000, given_ytd_cents: 2700000, given_ytd_prior_cents: 2000000, given_ytd_delta_pct: 35,
    projection_cents: 2970000, monthly: { current: even, prior: even }, method_mix: [], concentration: { segments: [] },
    funds: [
      { name: '25004 Building Fund', category: 'restricted', actual_cents: 2500000, prior_cents: 1800000 },
      { name: '40085 Retirement Distribution', category: 'restricted', actual_cents: 200000, prior_cents: 200000 },
    ],
  };
  const earned = {
    key: 'earned', label: 'Earned income', hh_label: 'Payers', households: 5, households_prior: 5,
    given_ytd_cents: 300000, given_ytd_prior_cents: 250000, projection_cents: 330000, monthly: { current: even, prior: even },
    method_mix: [], concentration: { segments: [] },
    funds: [{ name: '46015 Donut', category: 'earned', actual_cents: 300000, prior_cents: 250000 }],
  };
  return {
    year: 2026, prior_year: 2025, through_month: 12, through_label: 'Through December 31, 2026',
    fund_categories: [{ key: 'general', label: 'General Fund' }, { key: 'earned', label: 'Earned income' }, { key: 'restricted', label: 'Restricted & designated' }],
    categories: { general, earned, restricted, all: { ...general, key: 'all', label: 'All giving', funds: [] } },
    funds: [], monthly: { current: even, prior: even },
  };
}

const builder = {
  baseYear: 2026, targetYear: 2027,
  lines: [
    { category: 'Income:40 Donor Income:40085 Sunday Offering', classification: 'Income', name: '40085 Sunday Offering', baseActualCents: 39731300, baseBudgetCents: 42500000, priorActualCents: 41000000, projectedCents: 43000000 },
    { category: 'Income:46 FUNDRAISERS:46015 Donuts', classification: 'Income', name: '46015 Donuts', baseActualCents: 311300, baseBudgetCents: 300000, priorActualCents: 290000, projectedCents: 320000 },
    { category: 'Income:46 FUNDRAISERS:46010 Christmas Market', classification: 'Income', name: '46010 Christmas Market', baseActualCents: 198493, baseBudgetCents: 1500000, priorActualCents: 198400, projectedCents: 198493 },
    { category: 'Expenses:58 Salaries:58001 Lead Pastor', classification: 'Expenses', name: '58001 Lead Pastor', baseActualCents: 9119200, baseBudgetCents: 9000000 },
  ],
};

describe('council report figures from the Budget planner', () => {
  it('dates the report to today while the month is still running', () => {
    expect(councilAsOf(2026, 12, '2026-12-03')).toMatchObject({ iso: '2026-12-03', label: 'December 3, 2026' });
    expect(councilAsOf(2026, 11, '2026-12-03')).toMatchObject({ iso: '2026-11-30', label: 'November 30, 2026', fraction: 1 });
    expect(budgetShare(even, 12, 1)).toBeCloseTo(1);
    expect(budgetShare(even, 6, 1)).toBeCloseTo(0.5);
  });

  it('uses the planner’s actual, budget and projection, typed corrections included', () => {
    const out = applyPlannerFigures(board(), builder, '2026-12-03');
    const g = out.categories.general;
    expect(g.given_ytd_cents).toBe(39731300);
    expect(g.annual_budget_cents).toBe(42500000);
    expect(g.projection_cents).toBe(43000000);
    expect(g.budget_ytd_cents).toBe(Math.round(42500000 * budgetShare(even, 12, 3 / 31)));
    expect(g.budget_variance_cents).toBe(39731300 - g.budget_ytd_cents);
    expect(g.gifts_ytd_cents).toBe(36000000);
    expect(g.gifts_delta_pct).toBe(-7.7);
    expect(out.as_of_label).toBe('December 3, 2026');
  });

  it('shows a shared account once, keeps gift-only funds as gifts, and adds planner lines with no fund', () => {
    const out = applyPlannerFigures(board(), builder, '2026-12-03');
    const r = out.categories.restricted;
    const building = r.funds.find((f) => f.name === '25004 Building Fund');
    expect(building).toMatchObject({ source: 'gifts', actual_cents: 2500000, budget_ytd_cents: null, prior_cents: null });
    const retire = r.funds.find((f) => f.name === '40085 Retirement Distribution');
    expect(retire).toMatchObject({ source: 'counted_elsewhere', counted_in: '40085 General Fund', actual_cents: null });
    expect(r.given_ytd_cents).toBe(2500000);
    const e = out.categories.earned;
    expect(e.funds.map((f) => f.name)).toEqual(['46015 Donut', '46010 Christmas Market']);
    expect(e.given_ytd_cents).toBe(311300 + 198493);
    expect(e.annual_budget_cents).toBe(1800000);
    expect(out.categories.all.given_ytd_cents).toBe(39731300 + 311300 + 198493 + 2500000);
  });

  it('leaves the board alone when the planner is for a different year', () => {
    const b = board();
    expect(applyPlannerFigures(b, { ...builder, baseYear: 2025 }, '2026-12-03')).toBe(b);
  });

  it('labels the page in plain words', () => {
    const data = applyPlannerFigures(board(), builder, '2026-12-03');
    const html = renderCouncilReportPage({ result: { ok: true, data }, params: new URLSearchParams('lens=restricted'), today: '2026-12-03' });
    expect(html).toContain('Through December 3, 2026');
    expect(html).toContain('Received so far');
    expect(html).toContain('Budget for the year');
    expect(html).toContain('2025 full year');
    expect(html).toContain('(counted in 40085 General Fund)');
    expect(html).toContain('Lines marked * are not in the Budget planner');
    const gf = renderCouncilReportPage({ result: { ok: true, data }, params: new URLSearchParams('lens=general'), today: '2026-12-03' });
    expect(gf).toContain('General Fund received so far');
    expect(gf).toContain('$397,313');
    expect(gf).toContain('Expected by year end');
    expect(gf).toContain('Gifts recorded in Breeze are 7.7% below the same date in 2025');
    const mail = renderCouncilEmailHtml(data, 'general');
    expect(mail).toContain('Budget for the year');
    expect(mail).toContain('$397,313');
  });

  it('keeps the same-date comparison on gifts for the council brief and giving pages', () => {
    const out = applyPlannerFigures(board(), builder, '2026-12-03');
    expect(out.through_label).toBe('Through December 3, 2026');
    expect(sameDateGifts(out.categories.general)).toEqual({ now: 36000000, prior: 39000000 });
    expect(sameDateGifts(board().categories.general)).toEqual({ now: 36000000, prior: 39000000 });
  });
});
