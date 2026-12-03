import { buildLiveBoardPacket } from './board-packet-service.js';
import { escapeHtml, formatCents, formatSignedCents, renderSectionHeading, renderUnavailableCard } from './render-helpers.js';
import { COVER_NOTE_MAX } from './print-pages.js';
import { itemId, itemLabel } from './packet-selection-service.js';

function sourceLabel(source) {
  return source === 'live' ? 'live from Connect' : 'synthetic fixture';
}

function renderPacketCard(label, card, valueFn, hintFn) {
  if (!card) return renderUnavailableCard(label);
  return `<div class="card"><small>${escapeHtml(label)}</small><strong>${valueFn(card)}</strong><span>${hintFn(card)}</span></div>`;
}

// Each of the four cards below independently prefers the same live-first resolver result its own
// full page already uses -- churchReportLive (Church Report), balanceSheetLive (Balance Sheet,
// shell.js's `balanceSheet` variable), churchTrendLive (Church Report's multi-year trend), and
// giving/givingSource (already live-first and unconditional for this section before this change) --
// via buildLiveBoardPacket (see board-packet-service.js). Unlike the retired all-or-nothing
// buildSyntheticBoardPacket this replaced here, a missing/invalid input degrades only its own card
// to an honest "unavailable" placeholder (renderUnavailableCard) rather than throwing the whole
// page into shell.js's generic 503 -- the same standard Financial Health's own cards already apply.
// buildSyntheticBoardPacket itself is untouched and keeps its own dedicated test coverage; nothing
// here calls it anymore.
// The final report: the screens one person has chosen with "Add to final report", in the order they
// will print, with the cover letter and the print button.
function renderFinalReport({ selection, coverTemplate, canSaveTemplate, templateSaved }) {
  const post = (action, item, label, extra = '') => `<form method="POST" action="/api/v1/packet-selection" style="display:inline"><input type="hidden" name="action" value="${action}"><input type="hidden" name="id" value="${escapeHtml(itemId(item))}"><input type="hidden" name="back" value="/?section=packet"><button type="submit" class="button-outline" aria-label="${escapeHtml(`${label}: ${itemLabel(item)}`)}"${extra}>${label}</button></form>`;
  const rows = selection.map((item, i) => {
    const link = `/?${new URLSearchParams([['section', item.section], ['page', item.page], ...new URLSearchParams(item.query)]).toString()}`;
    return `<tr><td>${i + 1}</td><td><a href="${escapeHtml(link)}">${escapeHtml(itemLabel(item))}</a></td><td style="white-space:nowrap">${i > 0 ? post('up', item, '↑') : ''} ${i < selection.length - 1 ? post('down', item, '↓') : ''} ${post('remove', item, 'Remove')}</td></tr>`;
  }).join('');
  const list = selection.length
    ? `<div class="table-wrap"><table><thead><tr><th>#</th><th>Page</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>
      <form method="POST" action="/api/v1/packet-selection" style="margin:.4rem 0"><input type="hidden" name="action" value="clear"><input type="hidden" name="back" value="/?section=packet"><button type="submit" class="button-outline">Clear the list</button></form>`
    : '<p>Nothing yet. Open a report and choose <b>Add to final report</b> at the top of the page.</p>';
  const printForm = selection.length
    ? `<form method="GET" action="/print/board-packet" class="final-report-print">
        <input type="hidden" name="final" value="1"><input type="hidden" name="back" value="/?section=packet">
        <label for="final-note"><b>Cover letter</b> <small>(printed on the first page)</small></label>
        <textarea id="final-note" name="note" maxlength="${COVER_NOTE_MAX}" rows="10" style="width:100%;box-sizing:border-box;font:inherit">${escapeHtml(coverTemplate)}</textarea>
        ${templateSaved ? '<p class="status">Template saved. It will appear here next month.</p>' : ''}
        <p><button type="submit">Print final report</button>${canSaveTemplate ? ' <button type="submit" class="button-outline" formmethod="post" formaction="/print/board-packet/cover">Save letter as template</button>' : ''}</p>
      </form>`
    : '';
  return `<section class="report" aria-label="Final report">
    ${renderSectionHeading({ eyebrow: 'Board packet', heading: 'Your final report', badge: `${selection.length} page${selection.length === 1 ? '' : 's'}` })}
    ${list}
    ${printForm}
  </section>`;
}

export function renderPacketPage({ churchReportLive, balanceSheetLive, churchTrendLive, giving, givingSource, selection = null, coverTemplate = '', canSaveTemplate = false, templateSaved = false }) {
  const packet = buildLiveBoardPacket({ churchReportLive, balanceSheetLive, churchTrendLive, giving, givingSource });
  const heading = Number.isInteger(packet.fiscalYear) ? `${packet.fiscalYear} at a glance` : 'The year at a glance';
  const badge = !packet.ready ? 'Some figures missing' : packet.reconciled ? 'Figures check out' : 'Needs a second look';
  // Plain words for the council: what each figure means, not how it was computed. Sample figures
  // (never real ones) are the only case that needs saying.
  const sample = (c) => (c.source === 'live' ? '' : ' (sample figures, not real data)');
  const behind = (cents) => (cents === 0 ? 'right on budget' : cents > 0 ? `${formatCents(cents)} better than budget` : `${formatCents(-cents)} behind budget`);
  const cardsHtml = [
    renderPacketCard('Income minus expenses this year', packet.operating,
      (c) => formatSignedCents(c.actualNetCents),
      (c) => `The budget planned ${formatSignedCents(c.budgetNetCents)} for the year, so we are ${behind(c.varianceCents)}.${sample(c)}`),
    renderPacketCard('What we own minus what we owe', packet.position,
      (c) => formatCents(c.netAssetsCents),
      (c) => `We own ${formatCents(c.assetsCents)} and owe ${formatCents(c.liabilitiesCents)}.${sample(c)}`),
    renderPacketCard(`Compared with ${packet.trend ? packet.trend.priorFiscalYear : 'last year'}`, packet.trend,
      (c) => formatSignedCents(c.changeCents),
      (c) => `Income minus expenses: ${formatSignedCents(c.currentNetCents)} in ${c.currentFiscalYear} so far, ${formatSignedCents(c.priorNetCents)} for all of ${c.priorFiscalYear}.${sample(c)}`),
    renderPacketCard('Gifts recorded this year', packet.giving,
      (c) => formatCents(c.netCents),
      (c) => `${c.sourceRecordCount.toLocaleString('en-US')} gifts${c.reconciled ? '; the totals add up' : '; the totals do not add up yet, so check the giving records'}.${sample(c)}`),
  ].join('');
  return `${selection ? renderFinalReport({ selection, coverTemplate, canSaveTemplate, templateSaved }) : ''}<section class="report" aria-label="Board packet">
    ${renderSectionHeading({ eyebrow: 'Board packet', heading, badge })}
    <div class="grid">${cardsHtml}</div>
    <div class="no-print">
    <p>These four figures come from the Church Report, the Balance Sheet and the giving records, so they match what those pages show.</p>
    ${renderSectionHeading({ eyebrow: 'Printing', heading: 'Preparing this for the council', badge: 'Not saved', trend: true })}
    <p><a href="/print/board-packet">Print the board packet</a> to choose the reports, add a short cover note, and get one document with each report on its own page. The cover note is printed once and not kept.</p>
    </div>
  </section>`;
}
