import {createClient} from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.57.4/+esm';
import {SUPABASE_URL, SUPABASE_ANON_KEY} from './supabase-config.js';
import {resolvePosterCity, buildPoster, posterProducts} from './poster-data.js?v=20261204-1';
import {renderPoster} from './poster-render.js?v=20261201-4';
import {loadRajkotAssets, renderRajkotPoster} from './poster-rajkot.js?v=20261204-1';

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {persistSession:true, autoRefreshToken:true, detectSessionInUrl:false, storageKey:'vrcl-admin-auth'}
});
const $ = id => document.getElementById(id);
let city, rajkotPlate;
const art = new Image();
art.src = './assets/poster/ahmedabad-template-hd-v4.png?v=20261201-4';

let adminId = null, accessVersion = 0, selection = new Set(), snapshot = null;
let channel = null, refreshTimer, pending = null, queued = false, exporting = false;
let pickerSignature = '', posterSignature = '', currentModel = null;

function status(message, error = false) {
  $('status').textContent = message;
  $('status').classList.toggle('error', error);
}
function updateButtons() {
  $('refresh').disabled = !!pending || exporting;
  $('download').disabled = !adminId || !currentModel?.rows.length || !!pending || exporting;
}
function hidePoster() {
  currentModel = null; posterSignature = '';
  $('preview').hidden = true; $('previewTools').hidden = true; $('rateDetails').hidden = true; $('empty').hidden = true;
  $('rateTable').replaceChildren();
  if ($('poster').width !== 1) $('poster').width = 1;
  updateButtons();
}
function lock() {
  accessVersion++; adminId = null; snapshot = null; selection = new Set(); pickerSignature = '';
  clearTimeout(refreshTimer);
  $('selection').hidden = true; $('products').replaceChildren(); $('count').textContent = '';
  $('login').hidden = false; hidePoster();
  if (channel) { supabase.removeChannel(channel); channel = null; }
}
function preferenceKey() { return 'vrcl-poster-' + city.toLowerCase() + '-products-v1:' + adminId; }
function readSelection() {
  try {
    const saved = JSON.parse(localStorage.getItem(preferenceKey()));
    return new Set(Array.isArray(saved) ? saved.filter(id => typeof id === 'string') : []);
  } catch { return new Set(); }
}
async function requireAdmin() {
  const version = accessVersion;
  const {data:{session}, error} = await supabase.auth.getSession();
  if (error) throw error;
  if (version !== accessVersion) throw new Error('Session changed. Please sign in again.');
  if (!session) { lock(); throw new Error('Please sign in with your admin account.'); }
  const id = session.user.id;
  if (adminId && adminId !== id) { lock(); throw new Error('Account changed. Please refresh.'); }
  const result = await supabase.from('profiles').select('role,active').eq('id', id)
    .single().abortSignal(AbortSignal.timeout(15000));
  if (version !== accessVersion) throw new Error('Session changed. Please sign in again.');
  if (result.error) throw result.error;
  if (result.data?.role !== 'admin' || !result.data.active) { lock(); throw new Error('Active admin account required.'); }
  if (adminId !== id) { adminId = id; selection = readSelection(); }
  $('login').hidden = true;
}
function showPicker(products) {
  const signature = JSON.stringify(products.map(p => [p.id, p.name]));
  if (signature !== pickerSignature) {
    const labels = products.map(product => {
      const label = document.createElement('label'), input = document.createElement('input');
      input.type = 'checkbox'; input.value = product.id; input.checked = selection.has(product.id);
      label.append(input, product.name);
      return label;
    });
    $('products').replaceChildren(...labels);
    pickerSignature = signature;
  }
  for (const input of $('products').querySelectorAll('input')) input.checked = selection.has(input.value);
  const count = products.filter(product => selection.has(product.id)).length;
  $('count').textContent = count + ' of ' + products.length + ' selected';
  $('selectAll').disabled = !products.length || count === products.length;
  $('clear').disabled = !count;
  $('selection').hidden = false;
}
function exactTable(model) {
  const table = document.createElement('table'), head = table.createTHead().insertRow();
  for (const title of ['PRODUCT', ...model.columns]) {
    const cell = document.createElement('th'); cell.scope = 'col'; cell.textContent = title; head.append(cell);
  }
  const body = table.createTBody();
  for (const row of model.rows) {
    const tr = body.insertRow(), name = document.createElement('th');
    name.scope = 'row'; name.textContent = row.name; tr.append(name);
    for (const value of row.values) tr.insertCell().textContent = value;
  }
  $('rateTable').replaceChildren(table);
}
function display() {
  if (!snapshot || !adminId) return;
  const {products, rates} = snapshot;
  showPicker(products);
  try {
    const model = buildPoster(products, rates, selection, city);
    if (!model.rows.length) {
      hidePoster(); $('empty').hidden = false;
      $('empty').textContent = !products.length ? 'No active ' + city + ' products.' :
        products.some(p => selection.has(p.id)) ? 'These products have no saved rates for the supported poster packs.' :
        'Choose the products you want to quote.';
      status(city + ' rates connected · Auto refresh on');
      return;
    }
    const now = new Date();
    const signature = JSON.stringify([model.city, model.rows, model.terms, now.toLocaleDateString('en-GB',{timeZone:'Asia/Kolkata'})]);
    if (signature !== posterSignature) {
      if(city==='Rajkot') renderRajkotPoster($('poster'),art,model,now,rajkotPlate);
      else renderPoster($('poster'),art,model,now);
      exactTable(model); posterSignature = signature;
    }
    currentModel = model;
    $('empty').hidden = true; $('preview').hidden = false; $('previewTools').hidden = false; $('rateDetails').hidden = false;
    const stamp = model.latest ? new Date(model.latest).toLocaleString('en-IN', {
      timeZone:'Asia/Kolkata', day:'2-digit', month:'short', hour:'2-digit', minute:'2-digit'
    }) + ' IST' : '';
    const omitted = products.filter(p => selection.has(p.id)).length - model.rows.length;
    status(['Auto refresh on', stamp && 'Last rate update ' + stamp,
      omitted > 0 && omitted + ' selected without quotable rates'].filter(Boolean).join(' · '));
    updateButtons();
  } catch (error) { hidePoster(); status('Poster unavailable. ' + error.message, true); }
}
function changeSelection(ids) {
  if (!adminId || !snapshot) return;
  selection = ids;
  try { localStorage.setItem(preferenceKey(), JSON.stringify([...selection])); } catch { /* Available for this visit. */ }
  display();
}
$('products').addEventListener('change', event => {
  const input = event.target;
  if (input.type !== 'checkbox') return;
  const ids = new Set(selection);
  if (input.checked) ids.add(input.value); else ids.delete(input.value);
  changeSelection(ids);
});
$('selectAll').onclick = () => changeSelection(new Set(snapshot?.products.map(p => p.id)));
$('clear').onclick = () => changeSelection(new Set());

async function fetchSnapshot() {
  await requireAdmin();
  const version = accessVersion;
  const [ps, rs] = await Promise.all([
    supabase.from('products').select('id,code,name,city,sort_order,active').eq('city',city).eq('active',true)
      .order('sort_order').limit(1000).abortSignal(AbortSignal.timeout(15000)),
    supabase.from('rates').select('product_id,city,packing,rate,narration,sort_order,updated_at').eq('city',city)
      .order('sort_order').limit(1000).abortSignal(AbortSignal.timeout(15000))
  ]);
  if (ps.error) throw ps.error;
  if (rs.error) throw rs.error;
  if (ps.data.length >= 1000 || rs.data.length >= 1000) throw new Error('Rate list exceeds the verification limit.');
  if (!art.naturalWidth) await art.decode();
  // Load the shared bold poster faces for both cities; Rajkot also uses the plate image.
  rajkotPlate=await loadRajkotAssets();
  if (!adminId || version !== accessVersion) throw new Error('Session changed. Please sign in again.');
  snapshot = {products:posterProducts(ps.data, city), rates:rs.data};
  display(); watch();
}
function refresh() {
  if (!city) return Promise.resolve(false);
  if (pending) { queued = true; return pending; }
  pending = (async () => {
    try {
      do { queued = false; await fetchSnapshot(); } while (queued && adminId);
      return !$('status').classList.contains('error');
    } catch (error) {
      snapshot = null; $('selection').hidden = true; hidePoster();
      status('Rates could not be verified. ' + (error.message || 'Please retry.'), true);
      return false;
    } finally { pending = null; updateButtons(); }
  })();
  updateButtons(); return pending;
}
function schedule() {
  if (!adminId && !$('login').hidden) return;
  clearTimeout(refreshTimer); refreshTimer = setTimeout(() => void refresh(), 350);
}
function watch() {
  if (channel) return;
  channel = supabase.channel(city.toLowerCase() + '-poster')
    .on('postgres_changes', {event:'*',schema:'public',table:'rates'}, schedule)
    .on('postgres_changes', {event:'*',schema:'public',table:'products'}, schedule).subscribe();
}
$('zoom').onclick = () => {
  const enlarged = $('zoom').getAttribute('aria-pressed') !== 'true';
  $('preview').classList.toggle('zoomed', enlarged);
  $('zoom').setAttribute('aria-pressed', String(enlarged));
  $('zoom').textContent = enlarged ? 'Fit whole poster' : 'Enlarge preview';
};
$('refresh').onclick = () => void refresh();
$('loginForm').onsubmit = async event => {
  event.preventDefault(); $('loginBtn').disabled = true; $('loginMsg').textContent = 'Signing in…';
  try {
    const {error} = await supabase.auth.signInWithPassword({email:$('email').value.trim(),password:$('password').value});
    if (error) throw error;
    $('password').value = '';
    $('loginMsg').textContent = await refresh() ? '' : $('status').textContent;
  } catch (error) { $('loginMsg').textContent = error.message || 'Sign-in failed.'; }
  finally { $('loginBtn').disabled = false; }
};
$('download').onclick = async () => {
  if (exporting || !currentModel?.rows.length) return;
  exporting = true; $('download').textContent = 'Verifying rates…'; updateButtons();
  try {
    if (!await refresh() || !currentModel?.rows.length) return;
    const version = accessVersion, signature = posterSignature;
    const blob = await new Promise((resolve, reject) => $('poster').toBlob(
      b => b ? resolve(b) : reject(new Error('PNG export failed.')), 'image/png'));
    if (!adminId || version !== accessVersion || signature !== posterSignature || !currentModel) return;
    const url = URL.createObjectURL(blob), link = document.createElement('a');
    link.href = url;
    link.download = 'Vishwas-' + city + '-' + new Date().toLocaleDateString('en-GB', {timeZone:'Asia/Kolkata'}).replaceAll('/','-') + '.png';
    document.body.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000);
  } catch (error) { status('Download failed. ' + error.message, true); }
  finally { exporting = false; $('download').textContent = 'Download HD PNG'; updateButtons(); }
};
window.addEventListener('online', schedule); window.addEventListener('focus', schedule);
document.addEventListener('visibilitychange', () => { if (!document.hidden) schedule(); });
window.addEventListener('storage', event => {
  if (event.key === 'vrcl-admin-auth' && !event.newValue) lock();
  else if (event.key?.startsWith('VISHWAS_RATE_ADMIN_META')) schedule();
});
supabase.auth.onAuthStateChange((event, session) => {
  if (event === 'SIGNED_OUT' || (adminId && session?.user.id && adminId !== session.user.id)) lock();
});
setInterval(() => { if (adminId && !document.hidden) void refresh(); }, 15000);
try {
  city = resolvePosterCity(new URLSearchParams(window.location.search).get('city'));
  document.title = city + ' rate poster · Vishwas';
  $('cityLabel').textContent = city + ' wholesale';
  await refresh();
} catch (error) {
  status(error.message, true);
}
