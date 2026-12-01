// Budget › People & Pay: staffing cost, each staff role's planned pay against the cost-of-living
// adjustment, the draft compensation cap under several definitions, and benefit-line increases.
// It names roles and their planned pay, so only the roles allowed to see compensation (admin,
// council, compensation) may open it; the shell enforces that. Figures are the budget plan's own
// lines: each role's linked salary lines (Staff time) and the benefit and payroll lines. The
// guidance settings save with the Council brief's (`brief`, 'brief-pay' action, admin only).
import { escapeHtml as e } from './render-helpers.js';
import { normalizeBoardLayout, accountDisplayName } from './board-layout.js';
import { MISSION_GOALS, missionModel } from './mission-alignment.js';
import { missionChips, money, pageHref, sum, yearPicker, stackBar, END_COLORS } from './mission-ui.js';
import { COMP_DEFS, benefitPayrollLines, briefFrom, compensationOptions } from './council-brief.js';

const FULL = 10000;
const lowerFirst = (t) => t.charAt(0).toLowerCase() + t.slice(1);
const plan = (l) => l?.plan?.plannedAmountCents || 0;
const pct1 = (v) => (v == null || !Number.isFinite(v) ? '—' : `${v >= 0 ? '+' : ''}${v.toFixed(1)}%`);
const signed = (c) => (c > 0 ? `+${money(c)}` : money(c));

// The base a raise is measured from: this year's projection (default) or this year's budget.
const baseOf = (l, raiseBase) => (raiseBase === 'budget' ? (l.baseBudgetCents ?? l.projectedCents ?? null) : (l.projectedCents ?? l.baseBudgetCents ?? null));

export function peopleModel({ builder, data, layout = null }) {
  const brief = briefFrom(data?.brief);
  const model = missionModel(builder, data);
  const byCat = new Map(builder.lines.map((l) => [l.category, l]));
  const benefitCats = new Set(data.benefitLines || []);
  const roles = model.staff.map((p) => {
    const own = data.staff.find((s) => s.id === p.id)?.sources.filter((c) => !benefitCats.has(c)).map((c) => byCat.get(c)).filter(Boolean) || [];
    const planCents = sum(own.map(plan));
    const bases = own.map((l) => baseOf(l, brief.raiseBase));
    const base = bases.some((b) => b == null) ? null : sum(bases);
    const change = base == null ? null : planCents - base;
    const changePct = base ? (change / base) * 100 : null;
    const tested = !brief.colaSkip.includes(p.id) && base != null && base > 0;
    const colaTarget = base != null ? Math.round((base * (FULL + brief.colaBp)) / FULL) : null;
    const vsTarget = colaTarget != null ? planCents - colaTarget : null;
    const diffPts = changePct != null ? changePct - brief.colaBp / 100 : null;
    const status = !tested ? 'not tested' : Math.abs(diffPts) <= 0.1 ? 'At COLA' : diffPts < 0 ? 'Below COLA' : 'Above COLA';
    return { id: p.id, label: p.label, pool: p.pool, benefitShare: p.benefitShare, base, plan: planCents, change, changePct, tested, colaTarget, vsTarget, status, shares: p.pool ? p.parts.map((c) => Math.round((c / p.pool) * FULL)) : [0, 0, 0, 0] };
  });
  const tested = roles.filter((r) => r.tested);
  const testedBase = sum(tested.map((r) => r.base));
  const testedPlan = sum(tested.map((r) => r.plan));
  const colaCost = sum(tested.map((r) => r.colaTarget - r.base));
  const benefits = benefitPayrollLines(builder, data).map((l) => {
    const base = baseOf(l, brief.raiseBase);
    const change = base == null ? null : plan(l) - base;
    return { line: l, base, plan: plan(l), change, pct: base ? (change / base) * 100 : null };
  }).filter((b) => b.plan || b.base);
  const flagPct = brief.benefitFlagBp / 100;
  const flagged = benefits.filter((b) => b.pct != null && b.pct > flagPct).sort((a, b) => b.pct - a.pct);
  const comp = compensationOptions(builder, data, layout);
  const baseRows = roles.filter((r) => r.base != null);
  const salaryBase = sum(baseRows.map((r) => r.base));
  const salaryPlan = sum(roles.map((r) => r.plan));
  const benBase = benefits.every((b) => b.base != null) ? sum(benefits.map((b) => b.base)) : null;
  const benPlan = sum(benefits.map((b) => b.plan));
  return { brief, roles, tested, testedBase, testedPlan, colaCost, benefits, flagged, flagPct, comp, salaryBase, salaryPlan, benBase, benPlan,
    salaryGrowth: salaryBase && baseRows.length === roles.length ? ((salaryPlan - salaryBase) / salaryBase) * 100 : null,
    benefitGrowth: benBase ? ((benPlan - benBase) / benBase) * 100 : null };
}

const capTone = (pct, cap) => (pct <= cap ? 'cb-pos' : 'cb-neg');

export function renderPeoplePayPage({ builder, data, layout = null, params = null, admin = false, canSeePay = false, now = new Date() }) {
  const target = builder.targetYear;
  const top = `<div class="ma-noprint">${missionChips('people', target, { admin })}</div>
    <div class="ma-head"><div><span class="ma-eyebrow">Budget · Council</span><h2>People &amp; Pay</h2><p class="ma-sub">FY${target} staffing cost, pay increases against the cost-of-living adjustment, and the compensation-cap guidance</p></div><div class="ma-noprint">${yearPicker('people', target, now)}</div></div>`;
  if (!canSeePay) return `${top}<p class="cb-missing">People &amp; Pay shows each staff role’s planned pay, so only administrators, council and compensation viewers can open it. The Council brief shows compensation as one total share of the budget.</p>`;
  if (!data) return `${top}<p class="status status-error">Mission alignment could not be read. Reload to try again.</p>`;
  if (!data.staff.length) return `${top}<p class="cb-missing">No staff roles are set up yet. Bring them in from the compensation planner on <a href="${pageHref('staff-time', target)}">Staff time</a>, and link each role’s salary lines.</p>`;
  const lay = layout || normalizeBoardLayout(null);
  const m = peopleModel({ builder, data, layout });
  const { brief, comp } = m;
  const baseLabel = brief.raiseBase === 'budget' ? `FY${builder.baseYear} budget` : `FY${builder.baseYear} projected`;
  const cola = brief.colaBp / 100;
  const cap = brief.capBp / 100;
  const status = params?.get('status') === 'ok' && params?.get('mission') === '1' ? '<p class="status status-ok" role="status">Saved.</p>'
    : params?.get('status') === 'error' ? `<p class="status status-error" role="alert">${e(params.get('message') || 'That change could not be saved. Nothing was changed.')}</p>` : '';

  const kpis = `<div class="cb-kpis">
    <div><b>${money(comp.people.staff)}</b><span>Staff salaries + linked benefits, FY${target}</span></div>
    <div><b>${money(m.salaryPlan)}</b><span>Staff salaries</span></div>
    <div><b>${pct1(m.salaryGrowth)}</b><span>Salary growth vs ${baseLabel}</span></div>
    <div><b>${pct1(m.benefitGrowth)}</b><span>Benefit &amp; payroll growth</span></div>
  </div>`;

  const overview = `<section class="ma-panel"><div class="ma-section-head"><h3 style="margin:0">Staff overview</h3><span class="ma-muted">Salary lines and time are set on <a href="${pageHref('staff-time', target)}">Staff time</a></span></div>
    <div class="ma-frame"><table class="ma-table"><thead><tr><th scope="col">Role</th><th scope="col" class="num">${baseLabel}</th><th scope="col" class="num">FY${target} plan</th><th scope="col" class="num">Change</th><th scope="col" class="num">With benefits</th><th scope="col">Time by End</th></tr></thead><tbody>
    ${m.roles.map((r) => `<tr><td>${e(r.label)}</td><td class="num">${r.base == null ? '—' : money(r.base)}</td><td class="num"><b>${money(r.plan)}</b></td><td class="num">${pct1(r.changePct)}</td><td class="num">${money(r.pool)}</td><td style="min-width:140px">${stackBar(r.shares, { height: 10 })}</td></tr>`).join('')}
    </tbody><tfoot><tr><td>All staff</td><td class="num">${m.salaryGrowth == null ? '—' : money(m.salaryBase)}</td><td class="num">${money(m.salaryPlan)}</td><td class="num">${pct1(m.salaryGrowth)}</td><td class="num">${money(comp.people.staff)}</td><td></td></tr></tfoot></table></div>
    <p class="ma-note">${MISSION_GOALS.map(([, l], i) => `<span class="ma-dot" style="background:${END_COLORS[i]}"></span> ${l}`).join(' · ')} · hatched: time not yet allocated.</p></section>`;

  const defRows = COMP_DEFS.map(([k, label]) => {
    const a = comp.amounts[k];
    const w = comp.whole ? (a / comp.whole) * 100 : null;
    const c = comp.church && k !== 'mdo' ? (a / comp.church) * 100 : null;
    const on = k === brief.compDef;
    return `<tr${on ? ' class="ma-hit"' : ''}><td>${on ? `<b>${e(label)}</b> <span class="ma-badge info">As configured</span>` : e(label)}</td><td class="num">${money(a)}</td><td class="num"><b class="${capTone(w, cap)}">${w == null ? '—' : `${w.toFixed(1)}%`}</b></td><td class="num">${c == null ? 'n/a' : `<b class="${capTone(c, cap)}">${c.toFixed(1)}%</b>`}</td></tr>`;
  }).join('');
  const configured = comp.amounts[brief.compDef];
  const base = brief.compBase === 'church' ? comp.church : comp.whole;
  const confPct = base ? (configured / base) * 100 : 0;
  const headroom = Math.round((base * brief.capBp) / FULL) - configured;
  const guidance = `<div class="cb-two">
    <section class="ma-panel"><h3 style="margin:0">As configured</h3>
      <p class="ma-note">Counts: ${e(lowerFirst(COMP_DEFS.find(([k]) => k === brief.compDef)[1]))}. Out of: ${brief.compBase === 'church' ? 'church expenses without Mother’s Day Out' : 'the whole expense budget'} (${money(base)}).</p>
      <div class="cb-kpis"><div><b class="${capTone(confPct, cap)}">${confPct.toFixed(1)}%</b><span>FY${target} plan · compensation ÷ expenses</span></div><div><b>${money(configured)}</b><span>compensation counted</span></div><div><b class="${headroom < 0 ? 'cb-neg' : 'cb-pos'}">${signed(headroom)}</b><span>${headroom >= 0 ? 'headroom under' : 'over'} the ${cap}% cap (${money(Math.round((base * brief.capBp) / FULL))})</span></div></div>
      <div class="cb-track cb-wide"><span style="width:${Math.min(100, confPct / 0.6).toFixed(1)}%;background:${confPct <= cap ? '#2B6E4F' : '#B5412F'}"></span><i style="left:${Math.min(100, cap / 0.6).toFixed(1)}%"></i></div><p class="ma-note">Black tick: the ${cap}% cap. Scale to 60%. The Council brief and Policy checklist use this same setting.</p></section>
    <section class="ma-panel"><h3 style="margin:0">Definitions side by side</h3>
      <p class="ma-note">Each way of counting compensation, against the whole budget (${money(comp.whole)}) and against church expenses without Mother’s Day Out (${money(comp.church)}). Green is within the ${cap}% cap.</p>
      <table class="ma-table"><thead><tr><th scope="col">What counts as compensation</th><th scope="col" class="num">FY${target}</th><th scope="col" class="num">Whole budget</th><th scope="col" class="num">Church only</th></tr></thead><tbody>${defRows}</tbody></table></section>
  </div>`;

  const colaRows = m.roles.map((r) => `<tr${r.tested ? '' : ' class="ma-muted"'}><td>${e(r.label)}</td><td class="num">${r.base == null ? '—' : money(r.base)}</td><td class="num">${money(r.plan)}</td><td class="num">${r.change == null ? '—' : signed(r.change)}</td><td class="num">${pct1(r.changePct)}</td><td class="num">${r.colaTarget == null ? '—' : money(r.colaTarget)}</td><td class="num">${r.vsTarget == null ? '—' : signed(r.vsTarget)}</td><td>${r.tested ? `<span class="cb-tag cb-${r.status === 'At COLA' ? 'good' : 'watch'}">${r.status}</span>` : '<span class="ma-muted">Not tested</span>'}</td></tr>`).join('');
  const testedChange = m.testedPlan - m.testedBase;
  const colaTable = `<section class="ma-panel"><h3 style="margin:0">Pay increases against the ${cola}% COLA</h3>
    <p class="ma-note">Base: ${baseLabel} salary. Target = base × (1 + ${cola}%). “At COLA” means within 0.1 point.</p>
    <div class="ma-frame"><table class="ma-table"><thead><tr><th scope="col">Role</th><th scope="col" class="num">Base</th><th scope="col" class="num">FY${target} plan</th><th scope="col" class="num">Change</th><th scope="col" class="num">% change</th><th scope="col" class="num">COLA target</th><th scope="col" class="num">Plan vs target</th><th scope="col">Status</th></tr></thead><tbody>${colaRows}</tbody>
    ${m.tested.length ? `<tfoot><tr><td>Roles tested</td><td class="num">${money(m.testedBase)}</td><td class="num">${money(m.testedPlan)}</td><td class="num">${signed(testedChange)}</td><td class="num">${pct1(m.testedBase ? (testedChange / m.testedBase) * 100 : null)}</td><td class="num">${money(m.testedBase + m.colaCost)}</td><td class="num">${signed(testedChange - m.colaCost)}</td><td></td></tr></tfoot>` : ''}</table></div>
    ${m.tested.length ? `<p class="ma-note">Giving each tested role exactly the COLA would cost ${money(m.colaCost)}; the plan spends ${money(testedChange)}, ${money(Math.abs(testedChange - m.colaCost))} ${testedChange >= m.colaCost ? 'more' : 'less'} than the COLA.</p>` : ''}</section>`;

  const top1 = m.flagged[0];
  const headroomLine = top1 && headroom > 0 ? ` Compensation as configured has ${money(headroom)} of room left under the ${cap}% cap.` : '';
  const benefitsTable = `<section class="ma-panel"><h3 style="margin:0">Benefit costs: the “extraordinary increase” trigger</h3>
    ${top1 ? `<p class="cb-missing">${e(accountDisplayName(lay, top1.line.category, top1.line.name))} rises ${top1.pct.toFixed(1)}% (${money(top1.base)} → ${money(top1.plan)}).${headroomLine}</p>` : ''}
    <div class="ma-frame"><table class="ma-table"><thead><tr><th scope="col">Benefit or payroll line</th><th scope="col" class="num">${baseLabel}</th><th scope="col" class="num">FY${target} plan</th><th scope="col" class="num">Change</th><th scope="col" class="num">% change</th></tr></thead><tbody>
    ${m.benefits.map((b) => `<tr><td>${e(accountDisplayName(lay, b.line.category, b.line.name))}</td><td class="num">${b.base == null ? '—' : money(b.base)}</td><td class="num">${money(b.plan)}</td><td class="num">${b.change == null ? '—' : signed(b.change)}</td><td class="num">${b.pct == null ? '—' : `<b${b.pct > m.flagPct ? ' class="cb-warn"' : ''}>${pct1(b.pct)}</b>`}</td></tr>`).join('') || '<tr><td colspan="5" class="ma-muted">No benefit or payroll lines found in the plan.</td></tr>'}
    </tbody>${m.benefits.length ? `<tfoot><tr><td>All benefit &amp; payroll lines</td><td class="num">${m.benBase == null ? '—' : money(m.benBase)}</td><td class="num">${money(m.benPlan)}</td><td class="num">${m.benBase == null ? '—' : signed(m.benPlan - m.benBase)}</td><td class="num">${pct1(m.benefitGrowth)}</td></tr></tfoot>` : ''}</table></div>
    <p class="ma-note">Increases over ${m.flagPct}% are highlighted. Mother’s Day Out payroll is left out.</p></section>`;

  const form = admin ? `<details class="ma-panel ma-noprint"><summary><b>Guidance settings</b> <span class="ma-muted">COLA, cap, what counts, which roles are tested (draft, not policy)</span></summary>
    <form method="POST" action="/api/v1/planning/mission-save" style="display:flex;flex-direction:column;gap:14px;margin-top:12px">
      <input type="hidden" name="target" value="${target}"><input type="hidden" name="base" value="${builder.baseYear}"><input type="hidden" name="revision" value="${data.revision}"><input type="hidden" name="action" value="brief-pay"><input type="hidden" name="return_page" value="people"><input type="hidden" name="return_target" value="${target}">
      <div class="cb-whatif" style="border:0;margin:0;padding:0">
        <label class="field"><span>Cost-of-living adjustment %</span><input name="cola" inputmode="decimal" value="${cola}"></label>
        <label class="field"><span>Cap: compensation % of expenses</span><input name="cap" inputmode="decimal" value="${cap}"></label>
        <label class="field"><span>Flag benefit increases over %</span><input name="benefit_flag" inputmode="decimal" value="${m.flagPct}"></label>
        <label class="field"><span>Measure raises from</span><select name="raise_base"><option value="projected"${brief.raiseBase === 'projected' ? ' selected' : ''}>FY${builder.baseYear} projected</option><option value="budget"${brief.raiseBase === 'budget' ? ' selected' : ''}>FY${builder.baseYear} budget</option></select></label>
      </div>
      <div class="cb-whatif" style="border:0;margin:0;padding:0">
        <label class="field"><span>What counts as compensation</span><select name="comp_def">${COMP_DEFS.map(([k, l]) => `<option value="${k}"${k === brief.compDef ? ' selected' : ''}>${e(l)}</option>`).join('')}</select></label>
        <label class="field"><span>Out of</span><select name="comp_base"><option value="whole"${brief.compBase === 'whole' ? ' selected' : ''}>The whole budget</option><option value="church"${brief.compBase === 'church' ? ' selected' : ''}>Church only, without Mother’s Day Out</option></select></label>
      </div>
      <fieldset class="cb-fs"><legend>The COLA test applies to</legend><div style="display:flex;gap:14px;flex-wrap:wrap">${data.staff.map((p) => `<label><input type="checkbox" name="cola_role_${e(p.id)}" value="yes"${brief.colaSkip.includes(p.id) ? '' : ' checked'}> ${e(p.label)}</label>`).join('')}</div></fieldset>
      <div class="ma-actions"><button type="submit">Save guidance settings</button></div>
    </form></details>` : '';

  return `${top}${status}
    <p class="cb-missing"><b>Compensation guidance workbench (draft, not policy).</b> The definitions, cap and COLA here feed the Council brief and the Policy checklist.</p>
    ${kpis}${overview}${guidance}${colaTable}${benefitsTable}${form}`;
}
