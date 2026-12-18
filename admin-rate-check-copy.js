const companyName = 'VISHWAS REFOILS & CONSUMER LIMITED';
const defaultTerms = 'Rates are subject to change. Confirm latest rate before order.';

function comparableRates(rows) {
  const amounts = new Map();
  for (const row of rows || []) {
    const name = String(row.packing ?? '').trim().replace(/\s+/g, ' ').toUpperCase();
    if (!name) continue;
    const amount = Number(row.rate);
    // A duplicate label or a missing quote cannot identify a price movement.
    amounts.set(name, !amounts.has(name) && Number.isFinite(amount) && amount > 0 ? amount : null);
  }
  return amounts;
}

function direction(current, previous) {
  let up = false, down = false, compared = false;
  for (const [name, amount] of current) {
    const old = previous.get(name);
    if (amount == null || old == null) continue;
    compared = true;
    if (amount > old) up = true;
    if (amount < old) down = true;
  }
  return {compared, marker: [up && '🟢 ↑', down && '🔴 ↓'].filter(Boolean).join('  ')};
}

export function rateMarker(rows, history) {
  const newest = history?.[0]?.packing_rates;
  if (!Array.isArray(newest)) return '';
  const current = comparableRates(rows), latest = comparableRates(newest);
  const difference = direction(current, latest);
  if (difference.marker || !difference.compared) return difference.marker;
  // The history row written by Save All usually contains the current prices.
  // Compare its still-quoted packings to the immediately preceding publication.
  const previous = history?.[1]?.packing_rates;
  if (!Array.isArray(previous)) return '';
  const common = new Map([...current].filter(([name]) => latest.get(name) != null));
  return direction(common, comparableRates(previous)).marker;
}

export function formatRateMessage({city, name, rows, history, revised, date}) {
  const title = String(name).trim().replace(/^\*+|\*+$/g, '').trim();
  const marker = rateMarker(rows, history);
  const lines = ['JAY SIYARAM', '*' + companyName + '*', date];
  if (city === 'Ahmedabad') lines.push('CALL 9638377021 BHAVIK');
  if (revised) lines.push('', '*Revised Rates*');
  lines.push('', '*' + title + (marker ? '  ' + marker : '') + '*', '');
  for (const row of rows) lines.push(row.packing + '  ' + row.rate);
  lines.push('', 'TERMS & CONDITIONS', rows[0]?.narration?.trim() || defaultTerms);
  return lines.join('\n');
}

export async function readRateMessage(client, city, productId, revised) {
  // Both embedded lists come from one database read, including during a same-day revision.
  const {data, error} = await client.from('products')
    .select('name,rates(packing,rate,narration,sort_order),rate_history(packing_rates:snapshot->rates)')
    .eq('id', productId).eq('city', city).eq('active', true)
    .eq('rates.city', city).eq('rate_history.city', city)
    .order('sort_order', {referencedTable: 'rates'})
    .order('changed_at', {referencedTable: 'rate_history', ascending: false})
    .order('id', {referencedTable: 'rate_history', ascending: false})
    .limit(2, {referencedTable: 'rate_history'}).maybeSingle();
  if (error) throw error;
  if (!data?.rates?.length) throw new Error('No saved rates for this product.');
  const date = new Date().toLocaleDateString('en-GB', {
    day: '2-digit', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata'
  });
  return formatRateMessage({city, name:data.name, rows:data.rates, history:data.rate_history, revised, date});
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
    const text = await readRateMessage(client, city, button.dataset.copy, revised);
    if (!button.isConnected) return;
    if (!await copyText(text)) throw new Error('Clipboard unavailable.');
    button.textContent = 'COPIED ✓';
  } catch {
    button.textContent = 'COPY FAILED';
  } finally {
    setTimeout(() => { button.textContent = 'COPY'; button.disabled = false; }, 1200);
  }
}
