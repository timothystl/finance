import { describe, it, expect } from 'vitest';
import { Script } from 'node:vm';
import worker from '../apps/finance/shell.js';
import { IMPORT_SCRIPT } from '../apps/finance/giving-import-pages.js';

function env(role = 'admin') {
  const calls = [];
  return { calls, ENVIRONMENT: 'production', FINANCE_CONTRACT_API_KEY: 'key', CONNECT_SERVICE: {
    async fetch(req) {
      const url = new URL(req.url);
      if (url.pathname.endsWith('staff-role-v1')) return Response.json({ role, identity: 'test@example.test', permissions: { finance: 'edit', giving: 'edit' } });
      if (url.pathname.endsWith('giving-import-v1')) {
        calls.push(req.method === 'POST' ? await req.json() : {});
        return Response.json(req.method === 'POST' ? { id: 'job-1', cursor: 10, total: 10, complete: true } : { jobs: [], unmatched: [] });
      }
      return new Response('{}', { status: 503 });
    },
  } };
}
const headers = { 'Cf-Access-Jwt-Assertion': 'test-jwt', Origin: 'https://finance.test' };
function request(form, extra = {}) { return new Request('https://finance.test/api/v1/giving-import', { method: 'POST', body: form, headers: { ...headers, ...extra } }); }
describe('official import interface', () => {
  it('offers official Breeze and CSV previews in Finance, with the self-only script policy', async () => {
    const res = await worker.fetch(new Request('https://finance.test/?section=data&page=giving-imports', { headers }), env());
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Security-Policy')).toContain("script-src 'self'");
    const html = await res.text();
    expect(html).toContain('Import from Breeze');
    expect(html).toContain('Import CSV');
    expect(html).toContain('Saved previews and imports');
    new Script(IMPORT_SCRIPT);
  });
  it('forwards the complete CSV, including quoted newlines, for a preview only', async () => {
    const state = env(); const form = new FormData();
    const csv = 'Payment ID,Date,Amount,Fund(s),Note\n1,2026-01-01,10,1 General,"line one\nline two"';
    form.set('op', 'preview'); form.set('source', 'csv'); form.set('csv', new File([csv], 'giving.csv'));
    const res = await worker.fetch(request(form), state);
    expect(res.status).toBe(303);
    expect(res.headers.get('Location')).toContain('job=job-1');
    expect(state.calls).toHaveLength(1);
    expect(state.calls[0]).toMatchObject({ op: 'preview', source: 'csv', csv });
  });
  it('rejects cross-site requests and non-admins before invoking the import service', async () => {
    const form = new FormData(); form.set('op', 'apply'); form.set('job', 'job-1'); form.set('cursor', '0');
    const state = env();
    expect((await worker.fetch(request(form, { Origin: 'https://other.test' }), state)).status).toBe(403);
    expect(state.calls).toHaveLength(0);
    expect((await worker.fetch(request(form), env('finance'))).status).toBe(403);
    expect((await worker.fetch(new Request('https://finance.test/api/v1/breeze-giving-sync', { method: 'POST', body: form, headers: { ...headers, Origin: 'https://other.test' } }), state)).status).toBe(403);
  });
  it('imports a long Breeze range in one press: month-sized previews, each applied to the end', async () => {
    const posts = [];
    const el = (props = {}) => ({ textContent: '', hidden: false, disabled: false, children: [], appendChild(c) { this.children.push(c); return c; }, ...props });
    const out = el();
    const buttons = [el()];
    let submit;
    const form = { action: '/api/v1/giving-import', elements: { source: { value: 'breeze' }, start: { value: '2026-01-01' }, end: { value: '2026-03-15' } }, addEventListener: (_, fn) => { submit = fn; } };
    const document = {
      getElementById: (id) => (id === 'auto-import-result' ? out : null),
      querySelectorAll: (q) => (q === 'form[data-auto-import]' ? [form] : buttons),
      createElement: () => el(),
    };
    const fetch = async (_, { body }) => {
      const data = Object.fromEntries(body.entries());
      posts.push(data);
      if (data.op === 'preview') return Response.json({ id: `job-${data.start}`, total: 12, cursor: 0, complete: false, added: 10, updated: 1, unchanged: 1, protected: 0, cents: 1000, skipped: data.start === '2026-01-01' ? [{ paymentId: '7', date: '2026-01-05', cents: -500, personRef: '' }] : [], unmatched: ['44'] });
      const cursor = Math.min(12, Number(data.cursor) + 10);
      return Response.json({ id: data.job, total: 12, cursor, complete: cursor === 12 });
    };
    new Script(IMPORT_SCRIPT).runInNewContext({ document, fetch, FormData, Response, Promise, Object, Array, Number, String, Math, Date, Error });
    submit({ preventDefault() {} });
    for (let i = 0; i < 50 && !out.children[0]?.textContent.startsWith('Import complete'); i += 1) await new Promise((r) => setTimeout(r, 0));
    expect(posts.filter((p) => p.op === 'preview').map((p) => [p.start, p.end])).toEqual([['2026-01-01', '2026-01-31'], ['2026-02-01', '2026-03-03'], ['2026-03-04', '2026-03-15']]);
    expect(posts.filter((p) => p.op === 'apply')).toHaveLength(6);
    expect(out.children[0].textContent).toContain('36 payments');
    expect(out.children[0].textContent).toContain('30 new, 3 updated');
    expect(out.children.flatMap((c) => [c.textContent, ...c.children.map((x) => x.textContent)]).join(' ')).toContain('Breeze payment 7 on 2026-01-05: -$5.00');
    expect(buttons[0].disabled).toBe(false);
  });
  it('shows what an import will do and lists refunds set aside', async () => {
    const state = env();
    state.CONNECT_SERVICE = { async fetch(req) {
      const url = new URL(req.url);
      if (url.pathname.endsWith('staff-role-v1')) return Response.json({ role: 'admin', identity: 'test@example.test', permissions: { finance: 'edit', giving: 'edit' } });
      return Response.json({ id: 'job-1', total: 3, cursor: 0, complete: false, cents: 3000, added: 1, updated: 0, unchanged: 2, protected: 0, unmatched: [], skipped: [{ paymentId: '9', date: '2026-01-02', cents: -2500, personRef: '12' }], notices: ['Breeze’s activity log could not be read.'], gifts: [] });
    } };
    const html = await (await worker.fetch(new Request('https://finance.test/?section=data&page=giving-imports&job=job-1', { headers }), state)).text();
    expect(html).toContain('1 new · 0 changed in Breeze · 2 already imported');
    expect(html).toContain('1 refund or adjustment not imported');
    expect(html).toContain('activity log could not be read');
  });
});

describe('statement letters warn about gifts with no donor', async () => {
  const { renderLettersPage } = await import('../apps/finance/donor-letters-pages.js');
  const params = { type: 'year_end', year: 2026, thisYear: 2026, channel: 'email', today: '2026-12-02' };
  const page = (unassigned) => renderLettersPage({ result: { ok: true, data: { recipients: [], counts: { total: 0 }, unassigned } }, params, canEdit: true });
  it('shows how many gifts will appear on no statement', () => {
    expect(page({ gifts: 36, cents: 123456 })).toContain('36 gifts in 2026 ($1,234.56) have no donor attached');
    expect(page({ gifts: 0, cents: 0 })).not.toContain('no donor attached');
    expect(page(undefined)).not.toContain('no donor attached');
  });
});
