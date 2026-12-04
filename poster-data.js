export function resolvePosterCity(value) {
  if (value == null || value === 'Ahmedabad') return 'Ahmedabad';
  if (value === 'Rajkot') return 'Rajkot';
  throw new Error('Unknown poster city. Open a city poster from Rate Check.');
}
export const PACKINGS = Object.freeze([
  '15 KG N TIN', '15 KG S TIN', '15 LTR N TIN', '15 LTR S TIN',
  '15 LTR JAR/BUCKET',
  '5 LTR JAR', '4 KG JAR', '2 LTR JAR', '1 LTR BOTTLE', '1 LTR POUCH', '500 ML BOTTLE', '500 ML POUCH'
]);

export function packingKey(value) {
  return String(value ?? '').trim().toUpperCase()
    .replace(/[._–—-]+/g, ' ').replace(/(\d)([A-Z])/g, '$1 $2')
    .replace(/\b(?:LITRES?|LITERS?|LTRS?|L)\b/g, 'LTR').replace(/\bKGS?\b/g, 'KG')
    .replace(/\bNEW\b/g, 'N').replace(/\bOLD\b/g, 'S')
    .replace(/\b(?:BOTTLES?|BOTTELS?|BOTELS?)\b/g, 'BOTTLE')
    .replace(/\bPOUCHES\b/g, 'POUCH').replace(/\s+/g, ' ').trim()
    .replace(/^15 LTR (?:TAP JAR|JAR|BUCKET|JAR\s*\/\s*BUCKET)$/, '15 LTR JAR/BUCKET');
}

function family(product) {
  const name = product.name.toUpperCase();
  if (/PALM/.test(name)) return 0;
  if (/VIS[HV]*ITA/.test(name)) return /PLUS/.test(name) ? 3 : 1;
  if (/SOYA|SOYBEAN/.test(name)) return 2;
  if (/GROUNDNUT/.test(name)) return 4;
  if (/COTTON/.test(name)) return 5;
  return 6;
}

export function posterProducts(products, city = 'Ahmedabad') {
  return products.filter(p => p.city === city && p.active !== false)
    .sort((a, b) => family(a) - family(b) || (a.sort_order ?? 0) - (b.sort_order ?? 0) || a.name.localeCompare(b.name));
}

export function formatRate(value, packing) {
  if (value == null || String(value).trim() === '' || Number(value) === 0) return '—';
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0) throw new Error('Invalid saved rate for ' + packing);
  return number.toFixed(packing.endsWith('TIN') && Number.isInteger(number) ? 0 : 2);
}

// Join only by product ID, city and the exact pack. The approved 15 LTR jar/bucket
// column accepts either saved pack, but differing quoted rates remain an error.
// Never derive an S Tin or a second size from another rate.
export function buildPoster(products, rates, selection, city = 'Ahmedabad') {
  const chosen = posterProducts(products, city).filter(p => selection.has(p.id));
  const byProduct = new Map(chosen.map(p => [p.id, new Map()]));
  const notes = new Map();
  let latest = '';
  for (const rate of rates) {
    const row = byProduct.get(rate.product_id);
    if (rate.city !== city || !row) continue;
    // Rate Check reads the first saved narration for each product in packing order.
    if (city === 'Rajkot' && !notes.has(rate.product_id)) {
      notes.set(rate.product_id, String(rate.narration ?? '').trim() || 'Rates are subject to change. Confirm latest rate before order.');
    }
    const pack = packingKey(rate.packing);
    if (!PACKINGS.includes(pack)) continue;
    const value = formatRate(rate.rate, pack);
    // A missing quote for one container must not hide the other container's saved rate.
    if (pack === '15 LTR JAR/BUCKET' && value === '—') continue;
    if (row.has(pack) && row.get(pack) !== value) {
      throw new Error('Conflicting saved rates for ' + chosen.find(p => p.id === rate.product_id).name + ' / ' + pack);
    }
    row.set(pack, value);
    if (value !== '—' && rate.updated_at > latest) latest = rate.updated_at;
  }
  const rows = chosen.map(p => ({
    id: p.id, name: p.name, values: PACKINGS.map(pack => byProduct.get(p.id).get(pack) ?? '—')
  })).filter(row => row.values.some(value => value !== '—'));
  const grouped = new Map();
  for (const row of rows) {
    const note = notes.get(row.id);
    if (!note) continue;
    if (!grouped.has(note)) grouped.set(note, []);
    grouped.get(note).push(row.name);
  }
  const terms = [...grouped].map(([note, names]) => grouped.size === 1 ? note : names.join(', ') + ' — ' + note);
  return {city, columns: PACKINGS, rows, latest, terms};
}
