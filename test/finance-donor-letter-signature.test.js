import { describe, it, expect } from 'vitest';
import { placeSignature, renderNudgeLetter, renderReceiptLetter, renderStatementLetter, signatureBlock } from '../apps/finance/donor-letters.js';
import { renderLetterSettingsPage, renderPrintSheet } from '../apps/finance/donor-letters-pages.js';
import { mailingOf } from '../apps/finance/donor-letters-service.js';

// Fictional church settings and givers only.
const SIG = 'https://connect.timothystl.org/admin/letter-signature/0123456789abcdef0123456789abcdef.png';
const base = {
  church_name: 'Sample Church', church_ein: '00-0000000', online_giving_url: '',
  templates: { year_end: '<p>Dear {{name}},</p>{{gift_table}}<p>With gratitude,</p><p>Sample Church</p><p>Date: {{date}}</p>', midyear: '<p>Hi {{name}}</p>' },
};
const signed = { ...base, signer_name: 'Sample Pastor', signer_title: 'Pastor', signature_url: SIG };
const statement = { mode: 'person', kind: 'person', year: 2026, total_cents: 1000, person: { first_name: 'Ada', last_name: 'Sample' }, entries: [] };

describe('letter signature', () => {
  it('leaves letters unchanged when no signer is set', () => {
    expect(signatureBlock(base)).toBe('');
    expect(renderStatementLetter(statement, 'year_end', base, '2026-12-31')).toContain('<p>With gratitude,</p><p>Sample Church</p>');
    expect(renderNudgeLetter({ name: 'Ada', option: {} }, base)).toContain('<p>In Christ,<br>Sample Church</p>');
  });

  it('signs just after the closing line, with the image, name and title', () => {
    const html = renderStatementLetter(statement, 'year_end', signed, '2026-12-31');
    const at = html.indexOf('With gratitude,');
    const sig = html.indexOf('dl-signature');
    expect(at).toBeGreaterThan(0);
    expect(sig).toBeGreaterThan(at);
    expect(sig).toBeLessThan(html.indexOf('<p>Sample Church</p>'));
    expect(html).toContain(`src="${SIG}"`);
    expect(html).toContain('Sample Pastor<br>Pastor');
    expect(renderReceiptLetter({ name: 'Ada', amount_cents: 100, gift_date: '2026-01-01', suggested_monthly_cents: 1000 }, signed)).toContain('Sample Pastor');
    expect(renderNudgeLetter({ name: 'Ada', option: {} }, signed)).toContain('Sample Pastor');
  });

  it('puts the signature where {{signature}} is, or at the end with no closing line', () => {
    expect(placeSignature('<p>Hello</p><p>{{signature}}</p><p>PS</p>', signed)).toMatch(/^<p>Hello<\/p><div class="dl-signature".*<p>PS<\/p>$/);
    expect(placeSignature('<p>Hello</p>{{signature}}', base)).toBe('<p>Hello</p>');
    expect(placeSignature('<p>Hello</p>', { signer_name: 'Sample Pastor' })).toMatch(/^<p>Hello<\/p><div class="dl-signature"/);
  });

  it('escapes the signer and ignores a non-https signature address', () => {
    const html = signatureBlock({ signer_name: '<b>x</b>', signature_url: 'javascript:alert(1)' });
    expect(html).toContain('&lt;b&gt;x&lt;/b&gt;');
    expect(html).not.toContain('<img');
  });

  it('offers the signer fields and signature upload to an administrator', () => {
    const html = renderLetterSettingsPage({ config: { ok: true, data: signed }, canAdmin: true, params: { year: 2026, today: '2026-12-17' } });
    expect(html).toContain('name="signer_name" value="Sample Pastor"');
    expect(html).toContain('name="signature"');
    expect(html).toContain('name="remove_signature"');
    expect(html).toContain('{{signature}}');
  });
});

describe('window-envelope address on printed statements', () => {
  it('reads the mailing block from a statement', () => {
    expect(mailingOf({ mailing: { name: 'Ada Sample', lines: ['1 Sample St', '', 'Sampletown, MO 63000'] } })).toEqual({ name: 'Ada Sample', lines: ['1 Sample St', 'Sampletown, MO 63000'] });
    expect(mailingOf({})).toBeNull();
  });

  it('places the address for a window envelope and flags letters with none', () => {
    const html = renderPrintSheet({
      kind: 'letters', params: {}, keepFields: '', canEdit: false,
      letters: [
        { recipient_key: 'p1', html: '<div><div class="dl-head">Sample Church</div><p>Dear Ada</p></div>', mailing: { name: 'Ada Sample', lines: ['1 Sample St', 'Sampletown, MO 63000'] } },
        { recipient_key: 'p2', html: '<div><div class="dl-head">Sample Church</div><p>Dear Ben</p></div>', mailing: { name: 'Ben <Sample>', lines: [] } },
      ],
    });
    expect(html).toContain('@page{size:letter;margin:.5in 0}');
    expect(html).toContain('<div class="win">Ada Sample<br>1 Sample St<br>Sampletown, MO 63000</div>');
    expect(html).toContain('Ben &lt;Sample&gt;<br><span class="noaddr">No mailing address on file</span>');
    expect(html).toContain('1 letter has no mailing address on file.');
    expect(html.match(/class="sheet has-win"/g)).toHaveLength(2);
  });

  it('prints receipts and nudges without an address block', () => {
    const html = renderPrintSheet({ kind: 'receipts', params: {}, keepFields: '', canEdit: false, letters: [{ recipient_key: 'ge1:2026-01-01', html: '<p>Thanks</p>' }] });
    expect(html).not.toContain('class="win"');
    expect(html).not.toContain('window envelope');
  });
});
