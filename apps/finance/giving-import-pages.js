import { escapeHtml as e, formatCents } from './render-helpers.js';
import { isSameOriginPost } from './form-post.js';
import { fetchVerifiedRole } from './connect-role-client.js';

export async function importContract(env, jwt, body, job = '') {
  if (!env.CONNECT_SERVICE || !env.FINANCE_CONTRACT_API_KEY || !jwt) return { error: 'Your sign-in or the Connect connection is unavailable.' };
  try {
    const res = await env.CONNECT_SERVICE.fetch(new Request(`https://connect.timothystl.org/api/contracts/giving-import-v1${job ? `?job=${encodeURIComponent(job)}` : ''}`, {
      method: body ? 'POST' : 'GET', headers: { 'X-Contract-Key': env.FINANCE_CONTRACT_API_KEY, 'Cf-Access-Jwt-Assertion': jwt, 'Content-Type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(90000),
    }));
    const result = await res.json();
    return res.ok ? result : { error: result.error || 'The import was refused.' };
  } catch { return { error: 'The import response was interrupted. Reload its saved preview to see progress before retrying.' }; }
}
const home = '/?section=data&page=giving-imports';
function summaryLine(d) {
  if (!Number.isInteger(d.added)) return ` · ${d.protected} protected gifts kept unchanged`;
  return ` · ${d.added} new · ${d.updated} changed in Breeze · ${d.unchanged} already imported · ${d.protected} kept (corrected or deposited)`;
}
// Refunds and other negative amounts in Breeze are not imported as gifts; staff record each one
// as a refund on the original gift so it comes off that donor's statement.
function setAsideList(skipped) {
  if (!skipped?.length) return '';
  return `<div class="status status-pending"><p><b>${skipped.length} refund${skipped.length === 1 ? '' : 's'} or adjustment${skipped.length === 1 ? '' : 's'} not imported.</b> Breeze lists ${skipped.length === 1 ? 'it' : 'them'} with a negative amount. Record each as a refund on the original gift in Gift Entry › Transactions so the donor’s statement is right.</p>
    <table><thead><tr><th>Breeze payment</th><th>Date</th><th>Amount</th><th>Breeze donor</th></tr></thead><tbody>${skipped.map((x) => `<tr><td>${e(x.paymentId)}</td><td>${e(x.date)}</td><td>${formatCents(x.cents)}</td><td>${e(x.personRef || '—')}</td></tr>`).join('')}</tbody></table></div>`;
}
export async function handleGivingImport(request, env, url) {
  if (!isSameOriginPost(request, url)) return new Response('This request did not come from Finance.', { status: 403 });
  const jwt = request.headers.get('Cf-Access-Jwt-Assertion') || '';
  const role = await fetchVerifiedRole(env, jwt);
  if (!role.ok || role.role !== 'admin') return new Response('Giving imports require administrator access.', { status: 403 });
  if (Number(request.headers.get('Content-Length')) > 1200000) return new Response('Upload at most 1 MB.', { status: 413 });
  let form;
  try { form = await request.formData(); } catch { return new Response('The form could not be read.', { status: 400 }); }
  const op = String(form.get('op') || '');
  const job = String(form.get('job') || '');
  const body = { op, job, cursor: Number(form.get('cursor')), personRef: String(form.get('personRef') || ''), personId: Number(form.get('personId')) };
  if (op === 'preview') {
    body.source = String(form.get('source'));
    if (body.source === 'csv') {
      const file = form.get('csv');
      if (!file || typeof file.text !== 'function' || file.size > 1000000) return new Response('Choose a CSV file up to 1 MB.', { status: 400 });
      body.csv = await file.text();
    } else { body.start = String(form.get('start') || ''); body.end = String(form.get('end') || ''); }
  }
  const result = await importContract(env, jwt, body);
  if (request.headers.get('Accept') === 'application/json') return Response.json(result, { status: result.error ? 409 : 200 });
  const q = new URLSearchParams({ section: 'data', page: 'giving-imports', ...(result.id || job ? { job: result.id || job } : {}), ...(result.error ? { error: result.error } : {}) });
  return new Response(null, { status: 303, headers: { Location: `/?${q}` } });
}
export async function renderGivingImports(env, jwt, params) {
  const role = await fetchVerifiedRole(env, jwt);
  if (!role.ok || role.role !== 'admin') return '<section class="report"><h2>Giving imports</h2><p>Administrator access is required.</p></section>';
  const job = params.get('job') || '';
  const data = await importContract(env, jwt, undefined, job);
  const error = params.get('error') || data.error;
  const message = error ? `<p role="alert" class="status status-error">${e(error)}</p>` : '';
  if (job && !data.error) return `<section class="report"><h2>Review giving import</h2>${message}
    <p>${data.total} payments · ${formatCents(data.cents)}${summaryLine(data)} · ${data.unmatched.length} unmatched Breeze donor numbers.</p>
    <p>Gifts already in Connect are recognized and left as they are. Gifts with local corrections or deposit links are kept for separate review. Missing gifts are never deleted automatically. People and permissions remain in Connect.</p>
    ${setAsideList(data.skipped)}${(data.notices || []).map((n) => `<p class="status status-pending">${e(n)}</p>`).join('')}
    <p id="import-progress" role="status">${data.cursor} of ${data.total} processed. ${data.complete ? 'Import complete.' : 'Review the rows below before applying.'}</p>
    ${data.complete ? '' : `<form id="apply-import" method="POST" action="/api/v1/giving-import"><input type="hidden" name="op" value="apply"><input type="hidden" name="job" value="${e(job)}"><input type="hidden" name="cursor" value="${data.cursor}"><button type="submit">${data.cursor ? 'Resume import' : 'Apply reviewed import'}</button></form><script src="/giving-import.js" defer></script>`}
    <p><a href="${home}">Back to giving imports and donor matching</a></p>
    <table><thead><tr><th>Payment</th><th>Date</th><th>Amount</th><th>Funds</th><th>Action</th></tr></thead><tbody>${data.gifts.map(g => `<tr><td>${e(g.paymentId)}</td><td>${e(g.date)}</td><td>${formatCents(g.cents)}</td><td>${e(g.funds)}</td><td>${e(g.action)}</td></tr>`).join('')}</tbody></table></section>`;
  const today = new Date().toISOString().slice(0, 10);
  return `<section class="report"><h2>Giving imports</h2>${message}
    <p>Import official contributions here. These gifts feed giving reports, statements and batches. Choose the dates and press Import: each gift is compared with what Connect already has, new gifts are added, gifts changed in Breeze are updated, and gifts already imported are left alone. Corrected or deposited gifts are never overwritten. This is separate from the optional Breeze comparison copy.</p>
    <h3>From Breeze</h3><form method="POST" action="/api/v1/giving-import" data-auto-import><input type="hidden" name="op" value="preview"><input type="hidden" name="source" value="breeze"><label>From <input type="date" name="start" value="${today.slice(0, 5)}01-01" required></label> <label>Through <input type="date" name="end" value="${today}" required></label><p>Any range up to a year. Breeze is read a month at a time, so a long range takes a minute or two; keep this page open.</p><button type="submit">Import from Breeze</button></form>
    <h3>Upload giving CSV</h3><form method="POST" enctype="multipart/form-data" action="/api/v1/giving-import" data-auto-import><input type="hidden" name="op" value="preview"><input type="hidden" name="source" value="csv"><label>Breeze giving export <input type="file" name="csv" accept=".csv,.tsv,text/csv" required></label><p>Up to 1 MB. Include Payment ID, Date, Amount and Fund(s), with Breeze fund numbers. Person ID links gifts to existing people.</p><button type="submit">Import CSV</button></form>
    <div id="auto-import-result" role="status" aria-live="polite"></div><script src="/giving-import.js" defer></script>
    <h3 id="unmatched-donors-heading">Unmatched imported donors</h3><p>These Breeze donors are not linked to anyone in Connect yet, so their gifts appear on no statement. In Connect, run Sync People from Breeze (or link the Breeze person to an existing Connect person), then use Match gifts here. This fills only gifts without a donor; it never changes existing assignments.</p><div id="unmatched-donors">${(data.unmatched || []).map(p => `<div>Breeze ${e(p.person_ref)} · ${p.gifts} gift lines ${p.person_id ? `<form method="POST" action="/api/v1/giving-import"><input type="hidden" name="op" value="match"><input type="hidden" name="personRef" value="${e(p.person_ref)}"><input type="hidden" name="personId" value="${p.person_id}"><button type="submit">Match gifts to ${e(p.person_name)}</button></form>` : '— no linked Connect person yet.'}</div>`).join('') || '<p>No unmatched imported donors.</p>'}</div>
    <h3>Saved previews and imports</h3><ul>${(data.jobs || []).map(j => `<li><a href="${home}&amp;job=${e(j.id)}">${e(j.created_at)} · ${e(j.source)}</a> · ${j.cursor} processed</li>`).join('') || '<li>No imports yet.</li>'}</ul></section>`;
}
// Runs in the browser on the Giving imports pages. Resuming a saved import keeps working as before.
// The Import buttons do the whole job in one press, as Connect's old sync did: a long Breeze range
// is split into windows of at most 31 days (Connect previews one window at a time); each window is
// previewed, which compares every gift with Connect, and then applied to the end. Nothing is
// written as HTML; results are built from text nodes.
export const IMPORT_SCRIPT = `(function(){
function post(action,data){return fetch(action,{method:'POST',body:data,headers:{Accept:'application/json'}}).then(function(r){return r.json().then(function(d){if(!r.ok||d.error)throw new Error(d.error||'The import paused. Reload to see saved progress.');return d;});});}
function applyAll(action,job,cursor,onStep){var f=new FormData();f.set('op','apply');f.set('job',job);f.set('cursor',String(cursor));return post(action,f).then(function(d){onStep(d);return d.complete?d:applyAll(action,job,d.cursor,onStep);});}
var resume=document.getElementById('apply-import');
if(resume)resume.addEventListener('submit',function(event){event.preventDefault();var button=resume.querySelector('button');button.disabled=true;var status=document.getElementById('import-progress');
applyAll(resume.action,resume.elements.job.value,Number(resume.elements.cursor.value),function(d){resume.elements.cursor.value=d.cursor;status.textContent=d.cursor+' of '+d.total+' processed.';}).then(function(){status.textContent+=' Import complete.';resume.hidden=true;}).catch(function(error){status.textContent=error.message;button.disabled=false;button.textContent='Resume import';});});
function dayAdd(s,n){var d=new Date(s+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);}
function windows(start,end){var out=[];for(var a=start;a<=end;a=dayAdd(b,1)){var b=dayAdd(a,30);if(b>end)b=end;out.push([a,b]);}return out;}
function money(c){return (c<0?'-':'')+'$'+(Math.abs(c)/100).toFixed(2).replace(/\\B(?=(\\d{3})+(?!\\d))/g,',');}
function line(box,text,tag){var el=document.createElement(tag||'p');el.textContent=text;box.appendChild(el);return el;}
var out=document.getElementById('auto-import-result');
Array.prototype.forEach.call(document.querySelectorAll('form[data-auto-import]'),function(form){form.addEventListener('submit',function(event){event.preventDefault();
var buttons=document.querySelectorAll('form[data-auto-import] button');Array.prototype.forEach.call(buttons,function(b){b.disabled=true;});
out.textContent='';var progress=line(out,'Starting…');var total={payments:0,added:0,updated:0,unchanged:0,kept:0,cents:0,skipped:[],unmatched:{},notices:{}};
var parts;if(form.elements.source.value==='breeze'){var start=form.elements.start.value,end=form.elements.end.value;
if(!start||!end||start>end){progress.textContent='Choose a start date on or before the end date.';Array.prototype.forEach.call(buttons,function(b){b.disabled=false;});return;}
if(dayAdd(start,366)<=end){progress.textContent='Choose a range of a year or less.';Array.prototype.forEach.call(buttons,function(b){b.disabled=false;});return;}
parts=windows(start,end).map(function(w){var f=new FormData();f.set('op','preview');f.set('source','breeze');f.set('start',w[0]);f.set('end',w[1]);return {label:w[0]+' to '+w[1],data:f};});}
else parts=[{label:'the file',data:new FormData(form)}];
var chain=Promise.resolve();parts.forEach(function(part,n){chain=chain.then(function(){progress.textContent='Reading '+part.label+' ('+(n+1)+' of '+parts.length+')…';return post(form.action,part.data);}).then(function(job){
total.payments+=job.total;total.added+=job.added||0;total.updated+=job.updated||0;total.unchanged+=job.unchanged||0;total.kept+=job.protected||0;total.cents+=job.cents||0;(job.skipped||[]).forEach(function(x){total.skipped.push(x);});(job.unmatched||[]).forEach(function(x){total.unmatched[x]=1;});(job.notices||[]).forEach(function(x){total.notices[x]=1;});
if(job.complete||!job.total)return null;return applyAll(form.action,job.id,job.cursor,function(d){progress.textContent='Saving '+part.label+': '+d.cursor+' of '+d.total+' gifts ('+(n+1)+' of '+parts.length+')…';});});});
chain.then(function(){progress.textContent='Import complete. '+total.payments+' payments from Breeze ('+money(total.cents)+'): '+total.added+' new, '+total.updated+' updated because they changed in Breeze, '+total.unchanged+' already imported, '+total.kept+' kept as they are because they were corrected or deposited.';
Object.keys(total.notices).forEach(function(n){line(out,n);});
var unmatched=Object.keys(total.unmatched).length;if(unmatched){var p=line(out,unmatched+' Breeze donor number'+(unmatched===1?' is':'s are')+' not linked to anyone in Connect, so '+(unmatched===1?'its gifts':'their gifts')+' will not appear on a statement yet. ');var a=document.createElement('a');a.href='/?section=data&page=giving-imports#unmatched-donors';a.textContent='Show the unmatched donors';p.appendChild(a);}
var stale=document.getElementById('unmatched-donors');if(stale){stale.textContent='This list is from before the import. ';var r=document.createElement('a');r.href='/?section=data&page=giving-imports#unmatched-donors';r.textContent='Refresh it';stale.appendChild(r);}
if(total.skipped.length){line(out,total.skipped.length+' refund'+(total.skipped.length===1?'':'s')+' or adjustment'+(total.skipped.length===1?'':'s')+' (negative amounts in Breeze) were not imported. Record each as a refund on the original gift in Gift Entry, Transactions:','b');var ul=document.createElement('ul');total.skipped.forEach(function(x){line(ul,'Breeze payment '+x.paymentId+' on '+x.date+': '+money(x.cents)+(x.personRef?' (Breeze donor '+x.personRef+')':''),'li');});out.appendChild(ul);}
}).catch(function(error){progress.textContent=error.message+' Gifts from windows that finished are saved; run the import again and they will be recognized.';}).then(function(){Array.prototype.forEach.call(buttons,function(b){b.disabled=false;});});});});
})();`;
