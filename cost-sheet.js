import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.57.4/+esm';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './supabase-config.js';
import { calculateSheet, validateSheet } from './cost-sheet-core.js';
import { readCostSheet, saveCostSheet } from './cost-sheet-store.js';

const client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: 'vrcl-admin-auth' }
});
const $ = id => document.getElementById(id);
let sheet = null, products = [], rates = [], updatedAt = null, userId = null;
let dirty = false, conflict = false, busy = false, saving = false, epoch = 0, fresh = false;
let channel = null, refreshTimer = null;
const outputs = new Map();
const labels = ['Packing', 'Wholesale rate', 'GST paid rate', 'Discount', 'Freight', 'Cost rate', 'Margin', 'Special dis.', 'Final total', 'Current Maruti rate'];
const freightLabels = { T3: '15 KG / 15 LTR', T4: '5 LTR', T5: '2 LTR', T6: '1 LTR', T7: '500 ML', T32: 'Corn · 15 LTR', T33: 'Corn · 5 LTR', T35: 'Corn · 1 LTR' };
const clone = value => JSON.parse(JSON.stringify(value));
const date = value => new Date(value).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' });
function node(tag, className, text) { const n = document.createElement(tag); if (className) n.className = className; if (text != null) n.textContent = text; return n; }
function status(message, error = false) { $('status').textContent = message; $('status').classList.toggle('error', error); }
function updateButtons() {
  $('save').disabled = !sheet || !dirty || conflict || saving || !fresh;
  $('export').disabled = !sheet || saving;
  $('saveState').textContent = conflict ? 'Saved sheet changed · reload needed' : dirty ? 'Unsaved changes' : 'All changes saved';
  $('saveState').classList.toggle('dirty', dirty || conflict);
  $('syncTime').textContent = updatedAt ? 'Saved ' + date(updatedAt) : 'Not saved yet';
}
function lock(message) {
  epoch++; userId = null; sheet = null; products = []; rates = []; dirty = false; conflict = false; fresh = false; updatedAt = null;
  outputs.clear(); $('sections').replaceChildren(); $('freightInputs').replaceChildren();
  $('workspace').hidden = true; $('login').hidden = false; $('logout').hidden = true;
  if (channel) { client.removeChannel(channel); channel = null; }
  status(message, true); updateButtons();
}
async function requireAdmin() {
  const version = epoch;
  const { data: { session }, error } = await client.auth.getSession();
  if (version !== epoch) return null;
  if (error || !session) { lock('Sign in with the rate-site admin account to continue.'); return null; }
  const { data: profile, error: profileError } = await client.from('profiles').select('role,active').eq('id', session.user.id).single().abortSignal(AbortSignal.timeout(15000));
  if (version !== epoch) return null;
  if (profileError || profile?.role !== 'admin' || profile.active !== true) { lock('Admin access could not be verified. Open the admin login to continue.'); return null; }
  if (userId && userId !== session.user.id) { lock('Admin account changed. Reload this page.'); return null; }
  userId = session.user.id; return userId;
}
function input(ref, label) {
  const cell = sheet.cells[ref], element = node('input', 'amount' + (ref.startsWith('M') ? ' maruti-input' : ''));
  element.type = 'number'; element.step = 'any'; element.min = '0'; element.max = '1000000000';
  element.inputMode = 'decimal'; element.value = cell.value; element.dataset.cell = ref;
  element.setAttribute('aria-label', label); element.title = label + ' · Excel ' + ref;
  return element;
}
function cellView(ref, label, extraClass = '') {
  const td = node('td', extraClass), cell = sheet.cells[ref];
  if (cell?.kind === 'input') td.append(input(ref, label));
  else {
    const span = node('span', '', '—'); td.append(span);
    if (!outputs.has(ref)) outputs.set(ref, []); outputs.get(ref).push({ span, td });
  }
  return td;
}
function calculate() {
  if (!sheet) return;
  const result = calculateSheet(sheet, products, fresh ? rates : []);
  let missing = 0;
  for (const [ref, items] of outputs) {
    const error = result.errors.get(ref), cell = sheet.cells[ref];
    if (ref.startsWith('E') && error) missing++;
    for (const { span, td } of items) {
      span.textContent = error ? '—' : result.values.get(ref)?.fixed(2) ?? '—';
      td.classList.toggle('cell-error', Boolean(error));
      td.title = error || (cell?.kind === 'formula' ? 'Excel ' + ref + ': ' + cell.formula : 'Saved Rajkot wholesale rate');
    }
  }
  if (!fresh) status('Live rates could not be verified. Cost totals are hidden until refresh succeeds.', true);
  else if (conflict) status('Another admin changed the saved sheet. Export your draft if needed, then reload the saved sheet.', true);
  else if (missing) status(missing + ' packing rate(s) unavailable. Check each product’s Rajkot source; affected totals show —.', true);
  else status('Rajkot wholesale rates are linked. Yellow Maruti inputs update the related packing rates automatically.');
  updateButtons();
}
function applyFilter() {
  for (const element of $('sections').children) element.hidden = $('filter').value !== 'all' && element.dataset.section !== $('filter').value;
}
function render() {
  outputs.clear(); $('sections').replaceChildren(); $('freightInputs').replaceChildren();
  $('empty').hidden = Boolean(sheet); $('sheet').hidden = !sheet;
  if (!sheet) { updateButtons(); return; }
  const selected = $('filter').value;
  $('filter').replaceChildren(new Option('All products', 'all'));
  for (const [ref, label] of Object.entries(freightLabels)) {
    if (sheet.cells[ref]?.kind !== 'input') continue;
    const wrap = node('label', '', label); wrap.append(input(ref, label + ' freight')); $('freightInputs').append(wrap);
  }
  sheet.sections.forEach((section, index) => {
    $('filter').append(new Option(section.name, section.id));
    const block = node('section', 'oil-section'); block.dataset.section = section.id;
    const heading = node('div', 'oil-heading'), title = node('div', 'oil-title'), titleText = node('div');
    titleText.append(node('h2', '', section.name), node('small', '', section.rows.length + ' packings · Maruti Trading'));
    title.append(node('span', 'oil-number', String(index + 1).padStart(2, '0')), titleText);
    const sourceLabel = node('label', 'source-label', 'RAJKOT SOURCE'), select = node('select'); select.dataset.sectionSource = section.id;
    select.setAttribute('aria-label', section.name + ' Rajkot source'); select.append(new Option('Select Rajkot product', ''));
    for (const p of products) select.append(new Option(p.name, p.id));
    if (section.productId && !products.some(p => p.id === section.productId)) select.append(new Option('Source unavailable — choose a product', section.productId));
    select.value = section.productId || ''; sourceLabel.append(select); heading.append(title, sourceLabel); block.append(heading);
    const scroll = node('div', 'table-scroll'); scroll.tabIndex = 0; scroll.setAttribute('aria-label', section.name + ' cost table');
    const table = node('table'), cols = node('colgroup'); cols.append(node('col', 'pack'));
    for (let i = 1; i < 10; i++) cols.append(node('col', i === 9 || i === 8 ? 'wide' : ''));
    table.append(cols); const head = table.createTHead().insertRow();
    labels.forEach(text => { const th = node('th', '', text); th.scope = 'col'; head.append(th); });
    const body = table.createTBody();
    for (const row of section.rows) {
      const tr = body.insertRow(); tr.append(node('td', '', row.packing));
      for (const col of 'EFGHIJKLM') tr.append(cellView(col + row.row, section.name + ' ' + row.packing + ' ' + labels['EFGHIJKLM'.indexOf(col) + 1], col === 'L' ? 'final' : col === 'M' ? 'maruti' : ''));
    }
    scroll.append(table); block.append(scroll);
    if (section.note) block.append(node('div', 'formula-note', section.note));
    const oldRows = section.rows.filter(r => sheet.cells['O' + r.row]);
    if (oldRows.length) {
      const details = node('details', 'history'); details.append(node('summary', '', 'Old system comparison · from Excel'));
      const oldScroll = node('div', 'table-scroll'), oldTable = node('table'), oldHead = oldTable.createTHead().insertRow();
      ['Packing', 'Old system rate', 'Current Maruti rate', 'Difference'].forEach(t => oldHead.append(node('th', '', t)));
      const oldBody = oldTable.createTBody();
      for (const row of oldRows) {
        const tr = oldBody.insertRow(); tr.append(node('td', '', row.packing));
        for (const col of ['O', 'M', 'R']) {
          const ref = col + row.row;
          if (sheet.cells[ref]) tr.append(cellView(ref, section.name + ' ' + row.packing + ' ' + (col === 'O' ? 'old system' : 'Maruti')));
          else tr.append(node('td', '', '—'));
        }
      }
      oldScroll.append(oldTable); details.append(oldScroll); block.append(details);
    }
    $('sections').append(block);
  });
  $('filter').value = sheet.sections.some(s => s.id === selected) ? selected : 'all';
  applyFilter(); calculate();
}
function queueRefresh() { clearTimeout(refreshTimer); refreshTimer = setTimeout(() => refresh(), 400); }
function subscribe() {
  if (channel) return;
  channel = client.channel('cost-sheet-rajkot').on('postgres_changes', { event: '*', schema: 'public', table: 'rates' }, queueRefresh)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'products' }, queueRefresh)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'admin_state' }, queueRefresh).subscribe();
}
async function refresh({ discard = false } = {}) {
  if (busy || saving) return false;
  busy = true; const version = epoch;
  try {
    if (!await requireAdmin() || version !== epoch) return false;
    const [productResult, rateResult, stored] = await Promise.all([
      client.from('products').select('id,name,city,active,sort_order').eq('city', 'Rajkot').eq('active', true).order('sort_order').abortSignal(AbortSignal.timeout(15000)),
      client.from('rates').select('product_id,city,packing,rate,updated_at').eq('city', 'Rajkot').order('sort_order').abortSignal(AbortSignal.timeout(15000)),
      readCostSheet(client)
    ]);
    if (version !== epoch) return false;
    if (productResult.error || rateResult.error) throw productResult.error || rateResult.error;
    // Do not silently use a truncated PostgREST response as a complete rate sheet.
    if (rateResult.data.length >= 1000 || productResult.data.length >= 1000) throw new Error('Too many rates in one response. Contact the site administrator.');
    const productsChanged = JSON.stringify(products) !== JSON.stringify(productResult.data);
    products = productResult.data; rates = rateResult.data; fresh = true;
    let redraw = productsChanged || !sheet || discard;
    if (discard || !dirty) {
      if (updatedAt !== stored?.updated_at || !sheet || discard) { sheet = stored ? clone(stored.value) : null; redraw = true; }
      updatedAt = stored?.updated_at ?? null; dirty = false; conflict = false;
    } else if (updatedAt !== (stored?.updated_at ?? null)) conflict = true;
    $('workspace').hidden = false; $('login').hidden = true; $('logout').hidden = false;
    if (redraw) render(); else calculate();
    if (!sheet) status('Import the prepared Excel Cost Sheet backup to complete setup.');
    subscribe(); return true;
  } catch (error) {
    if (version === epoch) { fresh = false; calculate(); status('Could not verify the saved sheet and live rates: ' + error.message + '. Please refresh.', true); }
    return false;
  } finally { busy = false; updateButtons(); }
}
$('workspace').addEventListener('input', event => {
  const ref = event.target.dataset.cell; if (!ref || !sheet || sheet.cells[ref]?.kind !== 'input') return;
  sheet.cells[ref].value = event.target.value; dirty = true;
  // Keep any duplicate old-comparison inputs synchronized without moving focus.
  for (const other of $('workspace').querySelectorAll('input[data-cell]')) if (other !== event.target && other.dataset.cell === ref) other.value = event.target.value;
  calculate();
});
$('workspace').addEventListener('change', event => {
  const id = event.target.dataset.sectionSource; if (!id || !sheet) return;
  sheet.sections.find(s => s.id === id).productId = event.target.value || null; dirty = true; calculate();
});
$('filter').onchange = applyFilter;
$('refresh').onclick = () => refresh();
$('reload').onclick = () => { if (!dirty || window.confirm('Discard unsaved Cost Sheet changes and reload the saved version?')) refresh({ discard: true }); };
$('save').onclick = async () => {
  if (!sheet || !dirty || conflict || saving || busy) return;
  const version = epoch;
  try {
    validateSheet(sheet);
    if (!await requireAdmin() || version !== epoch) return;
    saving = true; $('workspace').disabled = true; updateButtons();
    const saved = await saveCostSheet(client, clone(sheet), updatedAt, userId);
    if (version !== epoch) return;
    updatedAt = saved.updated_at; sheet = clone(saved.value); dirty = false; conflict = false;
    status('Cost Sheet saved. Maruti inputs and costing settings are now available on your other devices.');
  } catch (error) { if (version === epoch) status(error.message, true); }
  finally { saving = false; $('workspace').disabled = false; updateButtons(); }
};
$('export').onclick = async () => {
  const version = epoch;
  if (!await requireAdmin() || version !== epoch || !sheet) return;
  const blob = new Blob([JSON.stringify({ type: 'vrcl-cost-sheet', exportedAt: new Date().toISOString(), sheet }, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob), a = node('a'); a.href = url; a.download = 'Maruti-Cost-Sheet-' + new Date().toISOString().slice(0,10) + '.json';
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
};
$('import').onchange = async event => {
  const file = event.target.files?.[0]; event.target.value = ''; if (!file) return;
  const version = epoch;
  try {
    if (file.size > 1000000) throw new Error('Backup is too large');
    if (!await requireAdmin() || version !== epoch) return;
    const parsed = JSON.parse(await file.text());
    if (version !== epoch) return;
    const imported = validateSheet(parsed.sheet ?? parsed);
    if (sheet && !window.confirm('Replace the current draft with this Cost Sheet backup? The cloud version changes only when you save.')) return;
    sheet = clone(imported); dirty = true; render(); status('Backup loaded as a draft. Check the Rajkot source for each oil, then Save Cost Sheet.');
  } catch (error) { if (version === epoch) status('Import failed: ' + error.message, true); }
};
$('logout').onclick = async () => { if (dirty && !window.confirm('Log out and discard unsaved Cost Sheet changes?')) return; lock('Signed out.'); await client.auth.signOut(); };
client.auth.onAuthStateChange(event => { if (event === 'SIGNED_OUT') lock('Signed out.'); else if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') queueRefresh(); });
window.addEventListener('beforeunload', event => { if (dirty) { event.preventDefault(); event.returnValue = ''; } });
window.addEventListener('focus', queueRefresh);
document.addEventListener('visibilitychange', () => { if (!document.hidden) queueRefresh(); });
setInterval(() => { if (!document.hidden) refresh(); }, 15000);
await refresh();
