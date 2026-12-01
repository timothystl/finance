// Budget › Income & Spending: where the budget year's money comes from and where it goes, how much
// is committed before any ministry is funded, how the spending lines up with the four Ends against
// the target mix, and every plan line with its change and class. Live figures only: the budget plan
// (Connect), the Chart of Accounts board layout and mission alignment. Whole budget or church only
// (without Mother's Day Out) is a GET choice; the classes (committed or flexible staff roles, and any
// line moved between fixed, flexible and ministry) save with the Council brief's settings.
// Staff appear only as committed and flexible totals; salary lines appear as plan lines, as on the
// Budget planner.
import { escapeHtml as e } from './render-helpers.js';
import { normalizeBoardLayout, accountDisplayName, boardCategoryFor, boardLabelFor } from './board-layout.js';
import { MISSION_GOALS, missionModel } from './mission-alignment.js';
import { missionChips, money, pageHref, sum, yearPicker, END_COLORS, dot } from './mission-ui.js';
import { briefFrom, offeringLine } from './council-brief.js';

const FULL = 10000;
const plan = (l) => l?.plan?.plannedAmountCents || 0;
const MDO_RE = /\bMDO\b|mother.?s day out/i;
export const CLASSES = {
  cstaff: ['Committed staff (salaries & benefits)', '#2F3E5C'],
  fstaff: ['Flexible staff (salaries & benefits)', '#8FA4CC'],
  fixed: ['Fixed operating costs', '#8A5A2B'],
  flex: ['Flexible operations', '#D2B06B'],
  ministry: ['Ministry & mission lines', '#2E8C87'],
  mdo: ['Mother’s Day Out', '#8E8E8E'],
};
const LINE_CLASS_LABEL = { fixed: 'Fixed', flex: 'Flexible', ministry: 'Ministry' };

function isMdo(lay, l) {
  if (MDO_RE.test(`${l.category} ${l.name || ''}`)) return true;
  return l.classification !== 'Income' && boardCategoryFor(lay, l.category, l.name, false).key === 'mdo';
}
// A non-staff, non-MDO expense line's class: saved choice, else property and leftover salary or
// benefit lines are fixed, and everything else is ministry.
export function defaultLineClass(lay, l) {
  const key = boardCategoryFor(lay, l.category, l.name, false).key;
  return ['property', 'salaries', 'benefits'].includes(key) || /capital|insurance|utilit|mortgage|interest|audit/i.test(`${l.category} ${l.name || ''}`) ? 'fixed' : 'ministry';
}

export function spendingModel({ builder, data, layout = null, view = 'whole' }) {
  const lay = layout || normalizeBoardLayout(null);
  const brief = briefFrom(data?.brief);
  const church = view === 'church';
  const model = missionModel(builder, data);
  const staffCats = new Map();
  for (const r of model.rows) if (r.isSource) staffCats.set(r.line.category, r);
  const flex = new Set(brief.flexRoles);
  const totals = { cstaff: 0, fstaff: 0, fixed: 0, flex: 0, ministry: 0, mdo: 0 };
  for (const p of model.staff) totals[flex.has(p.id) ? 'fstaff' : 'cstaff'] += p.pool;
  // Benefit pool not shared out to anyone (no roles yet) stays committed staff.
  const assignedPool = sum(model.staff.map((p) => p.pool));
  const sourceTotal = sum([...staffCats.values()].map((r) => r.cents));
  totals.cstaff += sourceTotal - assignedPool;
  const lineClass = (l) => {
    if (staffCats.has(l.category)) return 'staff';
    if (isMdo(lay, l)) return 'mdo';
    return brief.lineClass[l.category] || defaultLineClass(lay, l);
  };
  const expenses = builder.lines.filter((l) => l.classification !== 'Income');
  for (const l of expenses) {
    const c = lineClass(l);
    if (c !== 'staff') totals[c] += plan(l);
  }
  if (church) totals.mdo = 0;
  const income = builder.lines.filter((l) => l.classification === 'Income' && !(church && isMdo(lay, l)));
  const offering = offeringLine(builder, brief);
  const groups = new Map();
  const add = (key, label, cents, color) => { const g = groups.get(key) || { key, label, cents: 0, color }; g.cents += cents; groups.set(key, g); };
  const REV_COLORS = { donor: '#3F7F5F', earned: '#C9973A', passive: '#8FA4CC', restricted: '#B9A3E3' };
  for (const l of income) {
    if (offering && l.category === offering.category) add('offering', accountDisplayName(lay, l.category, l.name), plan(l), '#1F5D3F');
    else if (isMdo(lay, l) || /tuition/i.test(`${l.category} ${l.name || ''}`)) add('mdo', 'Mother’s Day Out tuition', plan(l), '#2E8C87');
    else { const k = boardCategoryFor(lay, l.category, l.name, true).key; add(k, boardLabelFor(lay, k, true), plan(l), REV_COLORS[k] || '#9AA8B2'); }
  }
  const incomeGroups = [...groups.values()].filter((g) => g.cents).sort((a, b) => b.cents - a.cents);
  const incomeTotal = sum(incomeGroups.map((g) => g.cents));
  const spendGroups = Object.entries(CLASSES).filter(([k]) => !(church && k === 'mdo')).map(([k, [label, color]]) => ({ key: k, label, color, cents: totals[k] })).filter((g) => g.cents);
  const expenseTotal = sum(spendGroups.map((g) => g.cents));
  const committed = totals.cstaff + totals.fixed;
  const leftForMinistry = incomeTotal - totals.cstaff - totals.fstaff - totals.fixed - totals.flex - totals.mdo;
  // Where each End's dollars come from: program lines, staff time, Mother's Day Out lines.
  const mdoParts = [0, 0, 0, 0];
  for (const r of model.rows) if (!r.isSource && r.parts && isMdo(lay, r.line)) r.parts.forEach((v, i) => { mdoParts[i] += v; });
  const endRows = MISSION_GOALS.map(([, l], i) => ({ label: l, direct: model.programTotals[i] - mdoParts[i], staff: model.staffTotals[i], mdo: church ? 0 : mdoParts[i] }));
  for (const r of endRows) r.total = r.direct + r.staff + r.mdo;
  const endTotal = sum(endRows.map((r) => r.total));
  const targets = brief.targets.map((v) => v / 100);
  const rowsByCat = new Map(model.rows.map((r) => [r.line.category, r]));
  return { brief, model, church, totals, incomeGroups, incomeTotal, spendGroups, expenseTotal, committed, leftForMinistry, endRows, endTotal, targets, lineClass, rowsByCat, lay, offering };
}

function stack(groups, total) {
  const t = total || 1;
  return `<div class="ma-bar" style="height:26px;border-radius:6px;margin:8px 0" role="img" aria-label="${e(groups.map((g) => `${g.label} ${money(g.cents)}`).join(', '))}">${groups.map((g) => `<div class="ma-seg" style="width:${((Math.max(0, g.cents) / t) * 100).toFixed(1)}%;background:${g.color}"></div>`).join('')}</div>
    <table class="ma-table"><tbody>${groups.map((g) => `<tr><td><span class="ma-dot" style="background:${g.color}"></span> ${e(g.label)}</td><td class="num">${money(g.cents)}</td><td class="num"><b>${((g.cents / t) * 100).toFixed(1)}%</b></td></tr>`).join('')}</tbody></table>`;
}
const pct1 = (v) => (v == null || !Number.isFinite(v) ? '—' : `${v.toFixed(0)}%`);

function explorer(s, builder, params) {
  const { lay } = s;
  const show = ['all', 'income', 'expense', 'fixed', 'flex', 'ministry', 'staff', 'mdo', 'changed'].includes(params?.get('show')) ? params.get('show') : 'all';
  const q = String(params?.get('q') || '').trim().toLowerCase().slice(0, 60);
  const lines = builder.lines.filter((l) => plan(l) || l.projectedCents || l.baseBudgetCents)
    .filter((l) => !(s.church && isMdo(lay, l)))
    .filter((l) => {
      const cls = l.classification === 'Income' ? 'income' : s.lineClass(l);
      const base = l.projectedCents ?? l.baseBudgetCents;
      if (show === 'income' && l.classification !== 'Income') return false;
      if (show === 'expense' && l.classification === 'Income') return false;
      if (['fixed', 'flex', 'ministry', 'staff', 'mdo'].includes(show) && cls !== show) return false;
      if (show === 'changed' && (base == null || base === plan(l))) return false;
      return !q || `${l.category} ${accountDisplayName(lay, l.category, l.name)}`.toLowerCase().includes(q);
    });
  const row = (l) => {
    const base = l.projectedCents ?? l.baseBudgetCents;
    const change = base == null ? null : plan(l) - base;
    const cls = l.classification === 'Income' ? '' : s.lineClass(l);
    const r = s.rowsByCat.get(l.category);
    const goals = l.classification === 'Income' ? '' : cls === 'staff' ? 'by staff time' : !r || r.status === 'needs' ? '<span class="ma-muted">not yet aligned</span>' : r.status === 'spread' ? 'like the budget' : MISSION_GOALS.map(([, g], i) => (r.shares[i] ? `${dot(i)}${r.shares[i] === FULL ? g : `${g} ${Math.round(r.shares[i] / 100)}`}` : '')).filter(Boolean).join(' ');
    return `<tr><td>${e(accountDisplayName(lay, l.category, l.name))}</td><td class="num">${base == null ? '—' : money(base)}</td><td class="num"><b>${money(plan(l))}</b></td><td class="num">${change == null ? '—' : `${change > 0 ? '+' : ''}${money(change)}`}</td><td class="num">${change == null || !base ? '—' : pct1((change / base) * 100)}</td><td>${cls === 'staff' ? 'Staff' : cls === 'mdo' ? 'MDO' : LINE_CLASS_LABEL[cls] || ''}</td><td class="ma-note">${goals}</td></tr>`;
  };
  const inc = lines.filter((l) => l.classification === 'Income');
  const exp = lines.filter((l) => l.classification !== 'Income');
  const section = (label, list) => (list.length ? `<tr class="ma-group"><th colspan="7" scope="rowgroup">${label} · ${money(sum(list.map(plan)))}</th></tr>${list.map(row).join('')}` : '');
  const opts = [['all', 'All lines'], ['income', 'Income'], ['expense', 'Expenses'], ['staff', 'Staff compensation'], ['fixed', 'Fixed operating'], ['flex', 'Flexible operations'], ['ministry', 'Ministry & mission'], ['mdo', 'Mother’s Day Out'], ['changed', 'Changed from last year']];
  return `<section class="ma-panel"><div class="ma-section-head"><h3 style="margin:0">Line explorer</h3><span class="ma-muted">Every plan line with nothing planned or projected left out. Change is against FY${builder.baseYear} projected.</span></div>
    <form method="GET" action="/" class="cb-whatif ma-noprint" style="border:0;margin:0;padding:0"><input type="hidden" name="section" value="planning"><input type="hidden" name="page" value="income-spending"><input type="hidden" name="target" value="${builder.targetYear}">${s.church ? '<input type="hidden" name="view" value="church">' : ''}
      <label class="field"><span>Show</span><select name="show">${opts.map(([k, l]) => `<option value="${k}"${k === show ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
      <label class="field"><span>Search</span><input name="q" value="${e(q)}" placeholder="Account or name" style="width:200px"></label><button type="submit" class="button-outline">Apply</button></form>
    <div class="ma-frame"><table class="ma-table"><thead><tr><th scope="col">Line</th><th scope="col" class="num">FY${builder.baseYear} projected</th><th scope="col" class="num">FY${builder.targetYear} plan</th><th scope="col" class="num">Change</th><th scope="col" class="num">%</th><th scope="col">Class</th><th scope="col">Ends</th></tr></thead>
    <tbody>${section('Income', inc)}${section('Expenses', exp)}${lines.length ? '' : '<tr><td colspan="7" class="ma-muted">No lines match.</td></tr>'}</tbody></table></div></section>`;
}

function classesForm(s, builder, data) {
  const lines = builder.lines.filter((l) => l.classification !== 'Income');
  const editable = lines.map((l, i) => ({ l, i })).filter(({ l }) => { const c = s.lineClass(l); return c !== 'staff' && c !== 'mdo' && (plan(l) || s.brief.lineClass[l.category]); });
  return `<details class="ma-panel ma-noprint"><summary><b>Classes</b> <span class="ma-muted">which staff roles are flexible, and which lines are fixed, flexible or ministry</span></summary>
    <form method="POST" action="/api/v1/planning/mission-save" style="display:flex;flex-direction:column;gap:14px;margin-top:12px">
      <input type="hidden" name="target" value="${builder.targetYear}"><input type="hidden" name="base" value="${builder.baseYear}"><input type="hidden" name="revision" value="${data.revision}"><input type="hidden" name="action" value="brief-classes"><input type="hidden" name="return_page" value="income-spending"><input type="hidden" name="return_target" value="${builder.targetYear}">
      ${data.staff.length ? `<fieldset class="cb-fs"><legend>Flexible staff roles (part-time or easier to adjust); the rest are committed</legend><div style="display:flex;gap:14px;flex-wrap:wrap">${data.staff.map((p) => `<label><input type="checkbox" name="role_flex_${e(p.id)}" value="yes"${s.brief.flexRoles.includes(p.id) ? ' checked' : ''}> ${e(p.label)}</label>`).join('')}</div></fieldset>` : ''}
      <fieldset class="cb-fs"><legend>Expense lines (property, insurance, utilities and capital are fixed; ministry categories are ministry, unless you change them)</legend>
        <div class="ma-frame"><table class="ma-table"><tbody>${editable.map(({ l, i }) => { const saved = s.brief.lineClass[l.category]; const def = defaultLineClass(s.lay, l); return `<tr><td>${e(accountDisplayName(s.lay, l.category, l.name))}</td><td class="num">${money(plan(l))}</td><td><select name="class_${i}" aria-label="${e(`Class for ${l.name || l.category}`)}"><option value="default"${saved ? '' : ' selected'}>Default (${LINE_CLASS_LABEL[def]})</option>${Object.entries(LINE_CLASS_LABEL).map(([k, v]) => `<option value="${k}"${saved === k ? ' selected' : ''}>${v}</option>`).join('')}</select></td></tr>`; }).join('')}</tbody></table></div></fieldset>
      <div class="ma-actions"><button type="submit">Save classes</button></div>
    </form></details>`;
}

export function renderIncomeSpendingPage({ builder, data, layout = null, params = null, admin = false, now = new Date() }) {
  const target = builder.targetYear;
  const church = params?.get('view') === 'church';
  const toggle = `<nav class="ma-tabs ma-noprint" aria-label="Whole budget or church only">${[['whole', 'Whole budget'], ['church', 'Church only (no MDO)']].map(([k, l]) => `<a href="${pageHref('income-spending', target, k === 'church' ? { view: 'church' } : {})}"${(k === 'church') === church ? ' aria-current="page"' : ''}>${l}</a>`).join('')}</nav>`;
  const top = `<div class="ma-noprint">${missionChips('income-spending', target, { admin })}</div>
    <div class="ma-head"><div><span class="ma-eyebrow">Budget · Council</span><h2>Income &amp; Spending</h2><p class="ma-sub">FY${target} plan · where the money comes from, where it goes, and how well it matches the four Ends</p></div><div class="ma-noprint" style="display:flex;gap:16px;align-items:flex-end;flex-wrap:wrap">${toggle}${yearPicker('income-spending', target, now)}</div></div>`;
  if (!data) return `${top}<p class="status status-error">Mission alignment could not be read. Reload to try again.</p>`;
  const s = spendingModel({ builder, data, layout, view: church ? 'church' : 'whole' });
  const status = params?.get('status') === 'ok' && params?.get('mission') === '1' ? '<p class="status status-ok" role="status">Saved.</p>'
    : params?.get('status') === 'error' ? `<p class="status status-error" role="alert">${e(params.get('message') || 'That change could not be saved. Nothing was changed.')}</p>` : '';
  const net = s.incomeTotal - s.expenseTotal;
  const kpis = `<div class="cb-kpis"><div><b>${money(s.incomeTotal)}</b><span>Planned income</span></div><div><b>${money(s.expenseTotal)}</b><span>Planned expenses</span></div><div><b class="${net < 0 ? 'cb-neg' : 'cb-pos'}">${money(net)}</b><span>Net as proposed</span></div></div>`;
  const gap = s.leftForMinistry - s.totals.ministry;
  const fixed = `<section class="ma-panel"><h3 style="margin:0">Fixed costs against what is left for ministry</h3>
    <div class="cb-kpis"><div><b>${money(s.committed)}</b><span>Committed: committed staff + fixed costs (${s.expenseTotal ? ((s.committed / s.expenseTotal) * 100).toFixed(1) : 0}% of expenses)</span></div>
      <div><b class="${s.leftForMinistry < 0 ? 'cb-neg' : ''}">${money(s.leftForMinistry)}</b><span>Income left for ministry after staff, fixed and flexible operations${s.church ? '' : ' and Mother’s Day Out'}</span></div>
      <div><b>${money(s.totals.ministry)}</b><span>Ministry &amp; mission lines budgeted</span></div></div>
    <p class="cb-lead">${gap >= 0 ? `Income covers the ministry lines with ${money(gap)} to spare.` : `Only ${money(s.leftForMinistry)} remains for ministry lines budgeted at ${money(s.totals.ministry)}: a ${money(-gap)} gap.`}</p></section>`;
  const sh = s.endTotal ? s.endRows.map((r) => (r.total / s.endTotal) * 100) : [0, 0, 0, 0];
  const mission = `<section class="ma-panel"><h3 style="margin:0">Mission alignment</h3>
    <p class="ma-note">Every budget line and staff member’s time by End${s.church ? ', without Mother’s Day Out' : ', whole budget including Mother’s Day Out'}. Ticks are the target mix from the Council brief.</p>
    <table class="cb-bars"><thead><tr><th scope="col" style="text-align:left">End</th><th scope="col" class="num">Share</th><th scope="col" style="width:34%"></th><th scope="col" style="text-align:right">Dollars</th><th scope="col" style="text-align:right">Target</th><th scope="col" style="text-align:right">Gap</th></tr></thead><tbody>
    ${MISSION_GOALS.map(([, l, sub], i) => `<tr><td>${dot(i)} <b>${l}</b> <span class="ma-muted">${sub}</span></td><td class="num">${Math.round(sh[i])}%</td><td class="cb-track" style="width:34%"><span style="width:${Math.min(100, sh[i] * 2).toFixed(1)}%;background:${END_COLORS[i]}"></span><i style="left:${Math.min(100, s.targets[i] * 2).toFixed(1)}%"></i></td><td class="num">${money(s.endRows[i].total)}</td><td class="num">${Math.round(s.targets[i])}%</td><td class="num">${sh[i] - s.targets[i] >= 0 ? '+' : ''}${Math.round(sh[i] - s.targets[i])}</td></tr>`).join('')}
    </tbody></table>${s.model.unassigned ? `<p class="ma-note">${money(s.model.unassigned)} is not yet aligned and is left out. <a href="${pageHref('mission', target)}">Align it on Line items by End</a>.</p>` : ''}
    <details class="cb-why"><summary>Where each End’s dollars come from</summary><div><table class="ma-table"><thead><tr><th scope="col">End</th><th scope="col" class="num">Program lines</th><th scope="col" class="num">Staff time</th>${s.church ? '' : '<th scope="col" class="num">Mother’s Day Out</th>'}<th scope="col" class="num">Total</th></tr></thead><tbody>
      ${s.endRows.map((r, i) => `<tr><td>${dot(i)} ${r.label}</td><td class="num">${money(r.direct)}</td><td class="num">${money(r.staff)}</td>${s.church ? '' : `<td class="num">${money(r.mdo)}</td>`}<td class="num"><b>${money(r.total)}</b></td></tr>`).join('')}</tbody></table></div></details></section>`;
  return `${top}${status}${kpis}
    <div class="cb-two">
      <section class="ma-panel"><h3 style="margin:0">Where the money comes from</h3><p class="ma-note">Planned income${s.church ? ', church only' : ', whole budget'}: ${money(s.incomeTotal)}</p>${stack(s.incomeGroups, s.incomeTotal)}</section>
      <section class="ma-panel"><h3 style="margin:0">Where the money goes</h3><p class="ma-note">Planned expenses: ${money(s.expenseTotal)}</p>${stack(s.spendGroups, s.expenseTotal)}</section>
    </div>
    ${fixed}${mission}${explorer(s, builder, params)}${admin ? classesForm(s, builder, data) : ''}`;
}
