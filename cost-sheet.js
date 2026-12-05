import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.57.4/+esm';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './supabase-config.js';
import { calculateSheet, validateSheet, editCostCell, savedWholesale } from './cost-sheet-core.js?v=20261205-fx1';
import { editGroups, isLocked, setLock, availablePackings, addCostPacking, movePacking } from './cost-sheet-packing.js?v=20261205-fx1';
import { createFormulaEditor } from './cost-sheet-editor.js';
import { readCostSheet, saveCostSheet } from './cost-sheet-store.js?v=20261205-fx1';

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
function cellLockReason(ref) {
  if (!sheet?.cells[ref]) return 'Select a cell.';
  if (sheet.cells[ref].kind === 'source') return 'Linked to Rajkot wholesale. Use this address in any cost formula.';
  const freight = ref.startsWith('T');
  const scope = freight ? 'sharedFreight' : sheet.sections.find(s => s.rows.some(r => r.row === Number(ref.slice(1))))?.id;
  return isLocked(sheet,scope,freight ? 'H' : ref[0]) ? 'This column is locked.' : '';
}
const editor = createFormulaEditor({ get:$, cell:ref=>sheet?.cells[ref], reason:cellLockReason, notify:updateButtons,
  write(ref,text) {
    if (!fresh || conflict || saving) throw new Error('Refresh the saved sheet before applying this edit.');
    sheet = editCostCell(sheet, ref, text, products, rates);
    dirty = true;
    render();
  }
});
function updateButtons() {
  $('save').disabled = !sheet || !(dirty || editor.pending) || conflict || saving || !fresh;
  $('export').disabled = !sheet || saving;
  $('saveState').textContent = conflict ? 'Saved sheet changed · reload needed' : (dirty || editor.pending) ? 'Unsaved changes' : 'All changes saved';
  $('saveState').classList.toggle('dirty', dirty || editor.pending || conflict);
  $('syncTime').textContent = updatedAt ? 'Saved ' + date(updatedAt) : 'Not saved yet';
}
function lock(message) {
  epoch++; userId = null; sheet = null; products = []; rates = []; dirty = false; conflict = false; fresh = false; updatedAt = null;
  editor.reset();
  if ($('packingDialog').open) $('packingDialog').close();
  $('marutiBase').replaceChildren(); $('packingChoices').replaceChildren();
  $('packingForm').reset?.();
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
function input(ref, label, scope) {
  const cell = sheet.cells[ref], element = node('input', 'amount' + (ref.startsWith('M') ? ' maruti-input' : ''));
  element.type = 'text';
  element.autocomplete = 'off';
  element.disabled = isLocked(sheet, scope, ref[0] === 'T' ? 'H' : ref[0]);
  element.dataset.address = ref; element.inputMode = 'decimal'; element.value = cell.value; element.dataset.cell = ref;
  element.setAttribute('aria-label', label); element.title = label + ' · Excel ' + ref;
  return element;
}
function showCell(ref, label, scope, container) {
  const cell = sheet.cells[ref];
  container.dataset.pickAddress = ref;
  if (cell.kind === 'input') { container.append(input(ref,label,scope)); return; }
  const span = node('button', 'cell-value' + (cell.kind === 'source' ? ' wholesale-box' : ''), '—');
  span.type = 'button'; span.dataset.address = ref;
  span.setAttribute('aria-label', label + ' · ' + ref);
  container.append(span);
  if (!outputs.has(ref)) outputs.set(ref, []);
  outputs.get(ref).push({span,td:container});
}
function cellView(ref, label, scope, extraClass = '') {
  const td = node('td', extraClass);
  showCell(ref,label,scope,td);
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
      span.classList.toggle('linked-result',cell.kind === 'formula' && result.wholesaleLinked.has(ref));
      td.classList.toggle('cell-error', Boolean(error));
      td.title = error || (cell?.kind === 'formula' ? 'Excel ' + ref + ': ' + cell.formula : 'Saved Rajkot wholesale rate');
    }
  }
  if (!fresh) status('Live rates could not be verified. Cost totals are hidden until refresh succeeds.', true);
  else if (conflict) status('Another admin changed the saved sheet. Export your draft if needed, then reload the saved sheet.', true);
  else if (missing) status(missing + ' packing rate(s) unavailable. Check each product’s Rajkot source; affected totals show —.', true);
  else if (result.errors.size) {
    const [ref,reason] = result.errors.entries().next().value;
    status('Check ' + ref + ' · ' + reason,true);
  } else status('Rajkot wholesale rates are up to date.');
  updateButtons();
}
function lockButton(scope, group, label) {
  const locked = isLocked(sheet, scope, group);
  const button = node('button', 'lock-button');
  button.type = 'button';
  button.setAttribute('aria-pressed', String(locked));
  button.setAttribute('aria-label', (locked ? 'Unlock ' : 'Lock ') + label);
  button.title = (locked ? 'Unlock ' : 'Lock ') + label;
  button.append(node('i', locked ? 'padlock closed' : 'padlock'));
  button.onclick = () => {
    if (!editor.submit()) return;
    setLock(sheet, scope, group, !isLocked(sheet, scope, group));
    dirty = true;
    render();
  };
  return button;
}

function allLocked() {
  return isLocked(sheet, 'sharedFreight', 'H') && sheet.sections.every(section =>
    editGroups.every(group => isLocked(sheet, section.id, group)));
}
$('allLocks').onclick = () => {
  if (!sheet || !editor.submit()) return;
  const value = !allLocked();
  for (const section of sheet.sections) {
    for (const group of editGroups) setLock(sheet, section.id, group, value);
  }
  setLock(sheet, 'sharedFreight', 'H', value);
  dirty = true;
  render();
};
$('freightLock').onclick = () => {
  if (!editor.submit()) return;
  setLock(sheet, 'sharedFreight', 'H', !isLocked(sheet, 'sharedFreight', 'H'));
  dirty = true;
  render();
};

let packingSectionId = null;
let packingRevision = null;
function updateBaseMode() {
  const linked = Boolean($('marutiBase').value);
  $('manualRate').hidden = linked;
  $('factorField').hidden = $('offsetField').hidden = !linked;
  $('packingForm').elements.maruti.required = !linked;
}
function updatePackingQuote() {
  const section = sheet?.sections.find(s => s.id === packingSectionId);
  if (!section) return;
  const name = $('newPacking').value.trim();
  if (!name) { $('packingRate').textContent = 'Choose a Rajkot packing or enter a new packing name.'; return; }
  try {
    const quote = savedWholesale(products, fresh ? rates : [], section.productId, name);
    $('packingRate').textContent = 'Rajkot wholesale · ₹' + quote.fixed(2);
  } catch (error) {
    $('packingRate').textContent = error.message + '. The wholesale cell will show — until a matching rate is saved.';
  }
}
function openPacking(id) {
  const section = sheet.sections.find(s => s.id === id);
  if (!section || !fresh || isLocked(sheet, id, 'packing')) return;
  packingSectionId = id;
  packingRevision = updatedAt;
  $('packingForm').reset();
  $('packingOil').textContent = section.name;
  $('packingError').textContent = '';
  $('packingChoices').replaceChildren(...availablePackings(section, rates).map(p => new Option(p, p)));
  $('marutiBase').replaceChildren(new Option('Enter outlet rate', ''));
  for (const row of section.rows) {
    const ref = 'M' + row.row;
    if (sheet.cells[ref].kind === 'input') $('marutiBase').append(new Option('Link to ' + row.packing, ref));
  }
  updateBaseMode();
  updatePackingQuote();
  $('packingDialog').showModal();
  $('newPacking').focus();
}
$('marutiBase').onchange = updateBaseMode;
$('newPacking').oninput = updatePackingQuote;
$('cancelPacking').onclick = () => $('packingDialog').close();
$('packingDialog').onclose = () => { packingSectionId = null; };
$('packingForm').onsubmit = event => {
  event.preventDefault();
  if (!sheet || !packingSectionId || !fresh || conflict || saving) {
    $('packingError').textContent = 'Refresh the saved rates before adding packing.';
    return;
  }
  if (packingRevision !== updatedAt) {
    $('packingError').textContent = 'The saved sheet changed. Close this form and reopen Add packing.';
    return;
  }
  const fields = Object.fromEntries(new FormData(event.target));
  try {
    sheet = addCostPacking(sheet, packingSectionId, { ...fields, packing: $('newPacking').value,
      base: $('marutiBase').value, round: event.target.elements.round.checked });
    dirty = true;
    $('packingDialog').close();
    render();
  } catch (error) { $('packingError').textContent = error.message; }
};

// Captured pointers support both mouse and touch. Keyboard users move the same stable row ID.
function packingHandle(section, row, tr) {
  const handle = node('button', 'grip', '⠿');
  handle.type = 'button';
  handle.dataset.moveRow = row.row;
  handle.disabled = isLocked(sheet, section.id, 'packing');
  handle.title = 'Drag to reorder, or use the arrow keys';
  handle.setAttribute('aria-keyshortcuts', 'ArrowUp ArrowDown');
  handle.setAttribute('aria-label', 'Move ' + section.name + ' ' + row.packing);
  let target = null;
  function clear() {
    target?.classList.remove('drop-target');
    target = null;
    tr.classList.remove('dragging');
  }
  function move(to) {
    if (!sheet || !movePacking(sheet, section.id, row.row, to)) return;
    dirty = true;
    render();
    $('sections').querySelector('[data-move-row="' + row.row + '"]')?.focus({ preventScroll: true });
  }
  function markTarget(event) {
    const hit = document.elementFromPoint(event.clientX, event.clientY)?.closest('tr[data-row]');
    target?.classList.remove('drop-target');
    target = hit?.parentElement === tr.parentElement && hit !== tr ? hit : null;
    target?.classList.add('drop-target');
  }
  handle.onpointerdown = event => {
    if (handle.disabled || event.button !== 0 || !event.isPrimary) return;
    event.preventDefault();
    handle.setPointerCapture(event.pointerId);
    tr.classList.add('dragging');
  };
  handle.onpointermove = event => {
    if (!handle.hasPointerCapture(event.pointerId)) return;
    if (event.clientY < 55) window.scrollBy(0, -16);
    else if (event.clientY > window.innerHeight - 55) window.scrollBy(0, 16);
    markTarget(event);
  };
  handle.onpointerup = event => {
    if (!handle.hasPointerCapture(event.pointerId)) return;
    markTarget(event);
    const to = Number(target?.dataset.row);
    clear();
    if (to) move(to);
  };
  handle.onlostpointercapture = handle.onpointercancel = clear;
  handle.onkeydown = event => {
    if (!['ArrowUp', 'ArrowDown'].includes(event.key)) return;
    event.preventDefault();
    const current = sheet.sections.find(s => s.id === section.id);
    const position = current.rows.findIndex(r => r.row === row.row);
    const other = current.rows[position + (event.key === 'ArrowUp' ? -1 : 1)];
    if (other) move(other.row);
  };
  return handle;
}

function applyFilter() {
  for (const element of $('sections').children) element.hidden = $('filter').value !== 'all' && element.dataset.section !== $('filter').value;
}
function render() {
  const view = new Map(Array.from($('sections').children, block => [block.dataset.section,{
    scroll:block.querySelector?.('.table-scroll')?.scrollLeft || 0, history:block.querySelector?.('.history')?.open
  }]));
  outputs.clear(); $('sections').replaceChildren(); $('freightInputs').replaceChildren();
  $('empty').hidden = Boolean(sheet); $('sheet').hidden = !sheet;
  if (!sheet) { editor.reset(); updateButtons(); return; }
  $('allLocks').textContent = allLocked() ? 'Unlock all' : 'Lock all';
  $('freightLock').textContent = isLocked(sheet, 'sharedFreight', 'H') ? 'Unlock freight' : 'Lock freight';
  const selected = $('filter').value;
  $('filter').replaceChildren(new Option('All products', 'all'));
  for (const [ref, label] of Object.entries(freightLabels)) {
    if (!sheet.cells[ref]) continue;
    const wrap = node('div','freight-field'); wrap.append(node('span','',label + ' · ' + ref)); showCell(ref, label + ' freight', 'sharedFreight',wrap); $('freightInputs').append(wrap);
  }
  sheet.sections.forEach(section => {
    $('filter').append(new Option(section.name, section.id));
    const block = node('section', 'oil-section'); block.dataset.section = section.id;
    const heading = node('div', 'oil-heading');
    heading.append(node('h2', '', section.name));
    block.append(heading);
    const controls = node('div', 'oil-controls');
    const add = node('button', 'add-pack', '+ Add packing');
    add.type = 'button';
    add.disabled = isLocked(sheet, section.id, 'packing');
    add.onclick = () => openPacking(section.id);
    const group = node('div', 'source-controls');
    const sourceLabel = node('label', 'source-label', 'Rajkot source'), select = node('select');
    select.dataset.sectionSource = section.id;
    select.disabled = isLocked(sheet, section.id, 'source');
    select.setAttribute('aria-label', section.name + ' Rajkot source'); select.append(new Option('Select Rajkot product', ''));
    for (const p of products) select.append(new Option(p.name, p.id));
    if (section.productId && !products.some(p => p.id === section.productId)) select.append(new Option('Source unavailable — choose a product', section.productId));
    select.value = section.productId || ''; sourceLabel.append(select); group.append(sourceLabel, lockButton(section.id, 'source', section.name + ' Rajkot source'));
    controls.append(group, add); block.append(controls);
    const scroll = node('div', 'table-scroll'); scroll.tabIndex = 0; scroll.setAttribute('aria-label', section.name + ' cost table');
    const table = node('table'), cols = node('colgroup'); cols.append(node('col', 'pack'));
    for (let i = 1; i < 10; i++) cols.append(node('col', i === 9 || i === 8 ? 'wide' : ''));
    table.append(cols); const head = table.createTHead().insertRow();
    const columns = ['packing', ...'EFGHIJKLM'];
    labels.forEach((text, index) => {
      const column = columns[index];
      const th = node('th', column === 'E' ? 'wholesale-head' : '');
      th.scope = 'col';
      th.append(node('span','excel-column',index ? column : 'D'),node('span', 'col-name', text));
      const editable = column !== 'E';
      if (editable) th.append(lockButton(section.id, column, section.name + ' ' + text));
      if (column === 'E') th.append(node('small', 'linked-caption', 'RAJKOT LINK'));
      head.append(th);
    });
    const body = table.createTBody();
    for (const row of section.rows) {
      const tr = body.insertRow();
      tr.dataset.row = row.row;
      const pack = node('td', 'pack-cell');
      pack.append(packingHandle(section, row, tr), node('span','row-address',String(row.row)), node('span', '', row.packing));
      tr.append(pack);
      for (const col of 'EFGHIJKLM') tr.append(cellView(col + row.row, section.name + ' ' + row.packing + ' ' + labels['EFGHIJKLM'.indexOf(col) + 1], section.id, col === 'E' ? 'wholesale' : col === 'L' ? 'final' : col === 'M' ? 'maruti' : ''));
    }
    scroll.append(table); block.append(scroll);
    if (section.note) block.append(node('div', 'formula-note', section.note));
    const oldRows = section.rows.filter(r => sheet.cells['O' + r.row]);
    if (oldRows.length) {
      const details = node('details', 'history'); details.append(node('summary', '', 'Old system comparison · from Excel'));
      const oldScroll = node('div', 'table-scroll'), oldTable = node('table'), oldHead = oldTable.createTHead().insertRow();
      ['Packing', 'Old system rate', 'Current Maruti rate', 'Difference'].forEach((t, i) => {
        const col = ['D','O','M','R'][i];
        const th = node('th'); th.append(node('span','excel-column',col),node('span','col-name',t));
        if (i) th.append(lockButton(section.id,col,section.name + ' ' + t));
        oldHead.append(th);
      });
      const oldBody = oldTable.createTBody();
      for (const row of oldRows) {
        const tr = oldBody.insertRow(); tr.append(node('td', '', row.packing));
        for (const col of ['O', 'M', 'R']) {
          const ref = col + row.row;
          if (sheet.cells[ref]) tr.append(cellView(ref, section.name + ' ' + row.packing + ' ' + (col === 'O' ? 'old system' : 'Maruti'), section.id));
          else tr.append(node('td', '', '—'));
        }
      }
      oldScroll.append(oldTable); details.append(oldScroll); block.append(details);
    }
    $('sections').append(block);
    const previous = view.get(section.id);
    if (previous) {
      scroll.scrollLeft = previous.scroll;
      const details = block.querySelector?.('.history');
      if (details) details.open = !!previous.history;
    }
  });
  $('filter').value = sheet.sections.some(s => s.id === selected) ? selected : 'all';
  applyFilter(); editor.redraw(); calculate();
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
    if (discard || !(dirty || editor.pending)) {
      if (discard) editor.reset();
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
  const owner = ref.startsWith('T') ? 'sharedFreight' : sheet.sections.find(section => section.rows.some(row => row.row === Number(ref.slice(1))))?.id;
  if (isLocked(sheet, owner, ref.startsWith('T') ? 'H' : ref[0])) return;
  if (event.target.value.trimStart().startsWith('=')) {
    const draft=event.target.value; event.target.value=sheet.cells[ref].value; editor.start(ref,draft); return;
  }
  sheet.cells[ref].value = event.target.value; dirty = true; editor.sync();
  // Keep any duplicate old-comparison inputs synchronized without moving focus.
  for (const other of $('workspace').querySelectorAll('input[data-cell]')) if (other !== event.target && other.dataset.cell === ref) other.value = event.target.value;
  calculate();
});
$('workspace').addEventListener('change', event => {
  const id = event.target.dataset.sectionSource; if (!id || !sheet || isLocked(sheet, id, 'source')) return;
  sheet.sections.find(s => s.id === id).productId = event.target.value || null; dirty = true; render();
});
$('filter').onchange = applyFilter;
$('refresh').onclick = () => refresh();
$('reload').onclick = () => { if (!(dirty || editor.pending) || window.confirm('Discard unsaved Cost Sheet changes and reload the saved version?')) refresh({ discard: true }); };
$('save').onclick = async () => {
  if (!sheet || conflict || saving || busy || !fresh || !editor.submit() || !dirty) return;
  const version = epoch;
  try {
    validateSheet(sheet);
    if (!await requireAdmin() || version !== epoch) return;
    saving = true; $('workspace').disabled = true; updateButtons();
    const saved = await saveCostSheet(client, clone(sheet), updatedAt, userId);
    if (version !== epoch) return;
    updatedAt = saved.updated_at; sheet = clone(saved.value); dirty = false; conflict = false; editor.sync();
    status('Cost Sheet saved. Maruti inputs and costing settings are now available on your other devices.');
  } catch (error) { if (version === epoch) status(error.message, true); }
  finally { saving = false; $('workspace').disabled = false; updateButtons(); }
};
$('export').onclick = async () => {
  if (!editor.submit()) return;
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
    editor.reset(); sheet = clone(imported); dirty = true; render(); status('Backup loaded as a draft. Check the Rajkot source for each oil, then Save Cost Sheet.');
  } catch (error) { if (version === epoch) status('Import failed: ' + error.message, true); }
};
$('logout').onclick = async () => { if ((dirty || editor.pending) && !window.confirm('Log out and discard unsaved Cost Sheet changes?')) return; lock('Signed out.'); await client.auth.signOut(); };
client.auth.onAuthStateChange(event => { if (event === 'SIGNED_OUT') lock('Signed out.'); else if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') queueRefresh(); });
window.addEventListener('beforeunload', event => { if (dirty || editor.pending) { event.preventDefault(); event.returnValue = ''; } });
window.addEventListener('focus', queueRefresh);
document.addEventListener('visibilitychange', () => { if (!document.hidden) queueRefresh(); });
setInterval(() => { if (!document.hidden) refresh(); }, 15000);
await refresh();
