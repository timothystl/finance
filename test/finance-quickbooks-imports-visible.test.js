import { describe, it, expect } from 'vitest';
import worker from '../apps/finance/shell.js';

// Connect answers only the role check here, so every report's figures fail to load.
function env(role = 'admin') {
  return { ENVIRONMENT: 'production', FINANCE_CONTRACT_API_KEY: 'key', CONNECT_SERVICE: { async fetch(req) {
    if (new URL(req.url).pathname.endsWith('staff-role-v1')) return Response.json({ role, identity: 'test@example.test', permissions: { finance: 'edit', giving: 'edit' } });
    return new Response('{}', { status: 503 });
  } } };
}
const headers = { 'Cf-Access-Jwt-Assertion': 'test-jwt' };
const forms = async (query, role) => {
  const html = await (await worker.fetch(new Request(`https://finance.test/?${query}`, { headers }), env(role))).text();
  return [...html.matchAll(/action="\/api\/v1\/connect-church-([a-z-]+)-preview"/g)].map((m) => m[1]);
};

describe('QuickBooks spreadsheet imports stay reachable', () => {
  it('lists every import on Data & Imports for an admin', async () => {
    expect(await forms('section=data')).toEqual(['budget-xlsx', 'balances-xlsx', 'balances-multi-year-xlsx', 'monthly-xlsx', 'activity-xlsx', 'budget-multi-year-xlsx']);
    expect(await forms('section=data', 'finance')).toEqual([]);
  });
  it('keeps the import on a report page whose figures cannot be read', async () => {
    expect(await forms('section=balance&page=position')).toEqual(['balances-xlsx']);
    expect(await forms('section=balance&page=multi-year')).toEqual(['balances-multi-year-xlsx']);
    expect(await forms('section=church&page=trend')).toEqual(['monthly-xlsx', 'activity-xlsx', 'budget-multi-year-xlsx']);
    expect(await forms('section=balance&page=position', 'finance')).toEqual([]);
  });
});
