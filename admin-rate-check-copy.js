const companyName = 'VISHWAS REFOILS & CONSUMER LIMITED';
const defaultTerms = 'Rates are subject to change. Confirm latest rate before order.';

// Only successful copies advance the comparison for this admin, city and product.
const pendingReceipts = new Map();
const looseColumns = 'loose_rate:snapshot->>loose_rate,loose_unit:snapshot->>loose_unit';
const historyColumns = 'changed_at,packing_source:snapshot->>packing_source,' + looseColumns;

function looseQuote(sourceId, row) {
  const raw = row?.loose_rate;
  if (!/^[0-9]+(?:\.[0-9]+)?$/.test(String(raw))) return null;
  const [integer, fraction = ''] = String(raw).split('.');
  const whole = integer.replace(/^0+(?=\d)/,'');
  const decimal = fraction.replace(/0+$/,'');
  const amount = decimal ? whole + '.' + decimal : whole;
  if (amount === '0') return null;
  // The admin publishes loose prices per 10 KG. An unknown unit cannot be compared.
  const unit = String(row.loose_unit || '').trim().toUpperCase();
  return unit ? {sourceId, unit, amount} : null;
}

export function rateMarker(current, previous) {
  if (!current || !previous || current.sourceId !== previous.sourceId || current.unit !== previous.unit) return '';
  const a = current.amount, b = previous.amount;
  if (a === b) return '';
  // Canonical decimal strings preserve the exact published precision.
  const difference = a.split('.')[0].length - b.split('.')[0].length;
  return (difference ? difference > 0 : a > b) ? '🟢 ↑' : '🔴 ↓';
}

export function formatRateMessage({city, name, rows, marker = '', revised, date}) {
  const title = String(name).trim().replace(/^\*+|\*+$/g, '').trim();
  const lines = ['JAY SIYARAM', '*' + companyName + '*', date];
  if (city === 'Ahmedabad') lines.push('CALL 9638377021 BHAVIK');
  if (revised) lines.push('', '*Revised Rates*');
  lines.push('', '*' + title + (marker ? '  ' + marker : '') + '*', '');
  for (const row of rows) lines.push(row.packing + '  ' + row.rate);
  lines.push('', 'TERMS & CONDITIONS', rows[0]?.narration?.trim() || defaultTerms);
  return lines.join('\n');
}

function latestHistory(query, limit) {
  return query.order('changed_at', {referencedTable:'rate_history', ascending:false})
    .order('id', {referencedTable:'rate_history', ascending:false})
    .limit(limit, {referencedTable:'rate_history'});
}

async function publishedLoose(client, city, productId, snapshot) {
  if (!snapshot) return null;
  if (city !== 'Udaan') return looseQuote(productId, snapshot);
  // Udaan stores the packing master's city and name at publish time. Read that
  // master's published loose price as of the same save, never its current draft.
  const source = /^(Rajkot|Ahmedabad) \/ (.+)$/.exec(snapshot.packing_source || '');
  if (!source || !snapshot.changed_at) return null;
  const [,sourceCity,sourceName] = source;
  const query = client.from('products').select('id,rate_history(' + looseColumns + ')')
    .eq('city', sourceCity).eq('name', sourceName).eq('rate_history.city', sourceCity)
    .lte('rate_history.changed_at', snapshot.changed_at).limit(2);
  const {data, error} = await latestHistory(query,1);
  if (error) throw error;
  return data?.length === 1 ? looseQuote(data[0].id, data[0].rate_history?.[0]) : null;
}

function receiptKey(userId, city, productId) {
  return ['rate_check_last_copy_v1',userId,city,productId].join(':');
}

async function readCopy(client, city, productId, revised, key) {
  const query = client.from('products')
    .select('name,rates(packing,rate,narration,sort_order),rate_history(' + historyColumns + ')')
    .eq('id', productId).eq('city', city).eq('active', true)
    .eq('rates.city', city).eq('rate_history.city', city)
    .order('sort_order', {referencedTable:'rates'});
  const [product, receipt] = await Promise.all([
    latestHistory(query,2).maybeSingle(),
    client.from('admin_state').select('value,updated_at').eq('key',key).maybeSingle()
  ]);
  if (product.error || receipt.error) throw product.error || receipt.error;
  const data = product.data;
  if (!data?.rates?.length) throw new Error('No saved rates for this product.');
  const history = data.rate_history || [];
  const previousRevision = receipt.data?.updated_at ?? null;
  const pending = pendingReceipts.get(key);
  const unsynced = pending && pending.previousRevision === previousRevision;
  const [current, previous] = await Promise.all([
    publishedLoose(client, city, productId, history[0]),
    unsynced ? pending.quote : receipt.data ? receipt.data.value?.quote : publishedLoose(client, city, productId, history[1])
  ]);
  const date = new Date().toLocaleDateString('en-GB', {
    day: '2-digit', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata'
  });
  const text = formatRateMessage({city, name:data.name, rows:data.rates, revised, date, marker:rateMarker(current,previous)});
  return {text, current, stored:receipt.data, previousRevision};
}

async function rememberCopy(client, key, userId, copy) {
  const {current, stored, previousRevision} = copy;
  const old = stored?.value?.quote;
  if (stored && (current === old || (current && old && current.sourceId === old.sourceId &&
      current.unit === old.unit && current.amount === old.amount))) {
    pendingReceipts.delete(key);
    return;
  }
  pendingReceipts.set(key,{quote:current, previousRevision});
  const timestamp = Math.max(Date.now(), (Date.parse(previousRevision) || 0) + 1);
  const update = {value:{quote:current}, updated_by:userId, updated_at:new Date(timestamp).toISOString()};
  // A slower copy cannot overwrite a receipt another device already advanced.
  const table = client.from('admin_state');
  const write = stored ? table.update(update).eq('key',key).eq('updated_at',previousRevision)
    : table.insert({key,...update});
  const {error} = await write.select('updated_at').maybeSingle();
  if (error && error.code !== '23505') throw error;
  pendingReceipts.delete(key);
}

async function copyText(text) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch { /* Use selection-based copying when clipboard permission is unavailable. */ }
  const field = document.createElement('textarea');
  field.value = text;
  field.setAttribute('readonly', '');
  field.style.position = 'fixed';
  field.style.left = '-9999px';
  document.body.appendChild(field);
  try {
    field.focus();
    field.select();
    return document.execCommand('copy');
  } finally { field.remove(); }
}

export async function copyProductRate(button, client, city, revised) {
  if (button.disabled) return;
  button.disabled = true;
  try {
    const {data, error} = await client.auth.getSession();
    const userId = data?.session?.user?.id;
    if (error || !userId) throw new Error('Admin login required.');
    const productId = button.dataset.copy;
    const key = receiptKey(userId,city,productId);
    const perform = async () => {
      const copy = await readCopy(client,city,productId,revised,key);
      if (!button.isConnected) return;
      if (!await copyText(copy.text)) throw new Error('Clipboard unavailable.');
      button.textContent = 'COPIED ✓';
      try { await rememberCopy(client,key,userId,copy); }
      catch { button.textContent = 'COPIED · SYNC FAILED'; }
    };
    if (navigator.locks) await navigator.locks.request(key, perform);
    else await perform();
  } catch {
    button.textContent = 'COPY FAILED';
  } finally {
    setTimeout(() => { button.textContent = 'COPY'; button.disabled = false; }, 1200);
  }
}
