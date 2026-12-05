// Exact decimal arithmetic: no intermediate currency rounding or dynamic code evaluation.
const abs = n => n < 0n ? -n : n;
const gcd = (a, b) => b ? gcd(b, a % b) : abs(a);
export class Decimal {
  constructor(n, d = 1n) {
    if (!d) throw new Error('Cannot divide by zero');
    if (d < 0n) { n = -n; d = -d; }
    const g = gcd(n, d); this.n = n / g; this.d = d / g;
  }
  static from(value) {
    if (value instanceof Decimal) return value;
    const s = String(value ?? '').trim();
    if (!/^-?\d{1,15}(?:\.\d{1,12})?$/.test(s)) throw new Error('Enter a valid amount');
    const [whole, fraction = ''] = s.split('.');
    return new Decimal(BigInt(whole + fraction), 10n ** BigInt(fraction.length));
  }
  add(v) { v = Decimal.from(v); return new Decimal(this.n*v.d+v.n*this.d, this.d*v.d); }
  sub(v) { v = Decimal.from(v); return new Decimal(this.n*v.d-v.n*this.d, this.d*v.d); }
  mul(v) { v = Decimal.from(v); return new Decimal(this.n*v.n, this.d*v.d); }
  div(v) { v = Decimal.from(v); return new Decimal(this.n*v.d, this.d*v.n); }
  equals(v) { v = Decimal.from(v); return this.n === v.n && this.d === v.d; }
  round(digits = 2) {
    if (!Number.isInteger(digits) || digits < -6 || digits > 8) throw new Error('Invalid rounding');
    const scale = 10n ** BigInt(Math.abs(digits));
    const n = abs(this.n) * (digits >= 0 ? scale : 1n);
    const d = this.d * (digits < 0 ? scale : 1n);
    const rounded = (n / d + (n % d * 2n >= d ? 1n : 0n)) * (this.n < 0n ? -1n : 1n);
    return digits >= 0 ? new Decimal(rounded, scale) : new Decimal(rounded * scale);
  }
  fixed(digits = 2) {
    const r = this.round(digits), scale = 10n ** BigInt(digits);
    const scaled = abs(r.n) * scale / r.d, s = scaled.toString().padStart(digits + 1, '0');
    return (r.n < 0n ? '-' : '') + (digits ? s.slice(0, -digits) + '.' + s.slice(-digits) : s);
  }
}

export function evaluateFormula(formula, resolve) {
  if (typeof formula !== 'string' || !formula.startsWith('=') || formula.length > 200) throw new Error('Invalid formula');
  const source = formula.slice(1).replace(/\$/g, '').replace(/\s+/g, '').toUpperCase();
  const tokens = source.match(/ROUND|[A-Z]{1,2}[1-9]\d{0,2}|\d+(?:\.\d+)?|[()+*/,\-]/g) || [];
  if (tokens.join('') !== source) throw new Error('Unsupported formula');
  let index = 0, depth = 0;
  function atom() {
    if (++depth > 30) throw new Error('Formula too complex');
    let token = tokens[index++], result;
    if (token === '+' || token === '-') result = atom().mul(token === '-' ? '-1' : '1');
    else if (token === '(') { result = sum(); if (tokens[index++] !== ')') throw new Error('Missing bracket'); }
    else if (token === 'ROUND') {
      if (tokens[index++] !== '(') throw new Error('Invalid ROUND');
      const value = sum();
      if (tokens[index++] !== ',') throw new Error('Invalid ROUND');
      const digits = sum();
      if (tokens[index++] !== ')' || digits.d !== 1n) throw new Error('Invalid ROUND');
      result = value.round(Number(digits.n));
    } else if (/^[A-Z]{1,2}[1-9]\d{0,2}$/.test(token || '')) result = resolve(token);
    else result = Decimal.from(token);
    depth--; return result;
  }
  function product() { let v = atom(); while (['*','/'].includes(tokens[index])) { const op = tokens[index++], b = atom(); v = op === '*' ? v.mul(b) : v.div(b); } return v; }
  function sum() { let v = product(); while (['+','-'].includes(tokens[index])) { const op = tokens[index++], b = product(); v = op === '+' ? v.add(b) : v.sub(b); } return v; }
  const value = sum(); if (index !== tokens.length) throw new Error('Invalid formula'); return value;
}

export function costPacking(value) {
  return String(value ?? '').trim().toUpperCase().replace(/[._–—-]+/g, ' ')
    .replace(/(\d)([A-Z])/g, '$1 $2').replace(/\b(?:LITRES?|LITERS?|LTRS?|L)\b/g, 'LTR')
    .replace(/\bKGS?\b/g, 'KG').replace(/\b(?:GMS?|GRAMS?)\b/g, 'GM')
    .replace(/\bNEW\b/g, 'N').replace(/\bOLD\b/g, 'S')
    .replace(/\b(?:BOT|BOTTLES?|BOTTELS?|BOTELS?)\b/g, 'BOTTLE')
    .replace(/\bPOUCHES\b/g, 'POUCH')
    .replace(/\bBUCCKET\b/g, 'BUCKET').replace(/\s+/g, ' ').trim()
    .replace(/^5 JAR$/, '5 LTR JAR')
    .replace(/^15 LTR (?:TAP JAR|JAR|BUCKET|JAR\s*\/\s*BUCKET)$/, '15 LTR JAR/BUCKET');
}

export function savedWholesale(products, rates, productId, packing) {
  const product = products.find(p => p.id === productId && p.city === 'Rajkot' && p.active !== false);
  if (!product) throw new Error('Select an active Rajkot product');
  const matches = rates.filter(r => r.city === 'Rajkot' && r.product_id === productId && costPacking(r.packing) === costPacking(packing));
  const quoted = matches.filter(r => r.rate != null && String(r.rate).trim() !== '' && !Decimal.from(r.rate).equals('0'));
  if (!quoted.length) throw new Error('Rajkot rate not available');
  const amount = Decimal.from(quoted[0].rate);
  if (amount.n < 0n) throw new Error('Invalid Rajkot rate');
  if (quoted.some(r => !amount.equals(r.rate))) throw new Error('Different saved rates for this packing');
  return amount;
}

export const COST_STATE_KEY = 'maruti_cost_sheet_v1';
export function validateSheet(sheet) {
  if (!sheet || sheet.version !== 1 || !Array.isArray(sheet.sections) || !sheet.sections.length || sheet.sections.length > 20 || !sheet.cells || typeof sheet.cells !== 'object' || Array.isArray(sheet.cells)) throw new Error('Invalid Cost Sheet backup');
  if (Object.keys(sheet.cells).length > 2000) throw new Error('Cost Sheet too large');
  const ids = new Set(), rows = new Set();
  for (const section of sheet.sections) {
    if (!/^[a-z][a-z0-9-]{0,30}$/.test(section.id) || ids.has(section.id) || typeof section.name !== 'string' || section.name.length > 80 || !Array.isArray(section.rows) || section.rows.length > 50) throw new Error('Invalid product section');
    ids.add(section.id);
    if (section.productId != null && (typeof section.productId !== 'string' || section.productId.length > 80)) throw new Error('Invalid source product');
    for (const row of section.rows) {
      if (!Number.isInteger(row.row) || row.row < 1 || row.row > 999 || rows.has(row.row) || typeof row.packing !== 'string' || row.packing.length > 60) throw new Error('Invalid packing row');
      rows.add(row.row);
      for (const column of 'EFGHIJKLM') if (!Object.hasOwn(sheet.cells, column + row.row)) throw new Error('Incomplete packing row');
    }
  }
  for (const [ref, cell] of Object.entries(sheet.cells)) {
    if (!/^[A-Z]{1,2}[1-9]\d{0,2}$/.test(ref) || !cell || typeof cell !== 'object') throw new Error('Invalid cell');
    if (cell.kind === 'input') { const value = Decimal.from(cell.value); if (value.n < 0n || value.n > 1000000000n * value.d) throw new Error('Amount out of range'); }
    else if (cell.kind === 'formula') evaluateFormula(cell.formula, () => Decimal.from('1'));
    else if (cell.kind === 'source') { if (!ids.has(cell.section) || typeof cell.packing !== 'string' || cell.packing.length > 60) throw new Error('Invalid rate link'); }
    else throw new Error('Unsupported cell');
  }
  return sheet;
}

export function calculateSheet(sheet, products = [], rates = []) {
  const values = new Map(), errors = new Map(), visiting = new Set();
  function get(ref) {
    if (values.has(ref)) return values.get(ref);
    if (errors.has(ref)) throw new Error(errors.get(ref));
    if (visiting.has(ref) || visiting.size > 100) throw new Error('Circular formula');
    visiting.add(ref);
    try {
      const cell = sheet.cells[ref]; if (!cell) throw new Error('Missing cell ' + ref);
      let value;
      if (cell.kind === 'source') value = savedWholesale(products, rates, sheet.sections.find(s => s.id === cell.section)?.productId, cell.packing);
      else if (cell.kind === 'formula') value = evaluateFormula(cell.formula, get);
      else if (cell.kind === 'input') value = Decimal.from(cell.value);
      else throw new Error('Invalid cell');
      values.set(ref, value); return value;
    } catch (error) { errors.set(ref, error.message); throw error; }
    finally { visiting.delete(ref); }
  }
  for (const ref of Object.keys(sheet.cells)) { try { get(ref); } catch { /* Display a clear error on affected cells only. */ } }
  return { values, errors };
}
