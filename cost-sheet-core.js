import { Decimal, evaluateFormula, parseFormula } from './cost-sheet-excel.js';
export { Decimal, evaluateFormula } from './cost-sheet-excel.js';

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
    else if (cell.kind === 'formula') parseFormula(cell.formula);
    else if (cell.kind === 'source') { if (!ids.has(cell.section) || typeof cell.packing !== 'string' || cell.packing.length > 60) throw new Error('Invalid rate link'); }
    else throw new Error('Unsupported cell');
  }
  const checked = new Set(), checking = new Set();
  function check(ref) {
    if (checked.has(ref)) return;
    if (checking.has(ref)) throw new Error('Circular reference at ' + ref);
    if (checking.size > 100) throw new Error('Too many dependent formulas');
    const cell = sheet.cells[ref];
    if (!cell) throw new Error('Unknown cell ' + ref);
    if (cell.kind === 'formula') {
      checking.add(ref);
      const parsed = parseFormula(cell.formula);
      for (const key of parsed.refs) check(key);
      for (const range of parsed.ranges) for (const key of range) if (Object.hasOwn(sheet.cells,key)) check(key);
      checking.delete(ref);
    }
    checked.add(ref);
  }
  for (const key of Object.keys(sheet.cells)) check(key);
  return sheet;
}

export function editCostCell(sheet, ref, text, products, rates) {
  const original = sheet.cells[ref];
  if (!original || original.kind === 'source') throw new Error('Wholesale rates come from the Rajkot rate page.');
  const value = String(text).trim();
  const cell = value.startsWith('=') ? { kind:'formula', formula:value } : { kind:'input', value };
  const next = { ...sheet, cells:{ ...sheet.cells, [ref]:cell } };
  validateSheet(next);
  if (cell.kind === 'formula') {
    const error = calculateSheet(next,products,rates).errors.get(ref);
    if (error && !/Rajkot|saved rates/i.test(error)) throw new Error(error);
  }
  return next;
}

export function calculateSheet(sheet, products = [], rates = []) {
  const values = new Map(), errors = new Map(), visiting = new Set(), wholesaleLinked = new Set();
  function dependency(owner, ref) {
    try { return get(ref); }
    finally { if (wholesaleLinked.has(ref)) wholesaleLinked.add(owner); }
  }
  function get(ref) {
    if (values.has(ref)) return values.get(ref);
    if (errors.has(ref)) throw new Error(errors.get(ref));
    if (visiting.has(ref) || visiting.size > 100) throw new Error('Circular formula');
    visiting.add(ref);
    try {
      const cell = sheet.cells[ref]; if (!cell) throw new Error('Missing cell ' + ref);
      let value;
      if (cell.kind === 'source') {
        wholesaleLinked.add(ref);
        value = savedWholesale(products, rates, sheet.sections.find(s => s.id === cell.section)?.productId, cell.packing);
      }
      else if (cell.kind === 'formula') value = evaluateFormula(cell.formula, key => dependency(ref,key), key => Object.hasOwn(sheet.cells, key));
      else if (cell.kind === 'input') value = Decimal.from(cell.value);
      else throw new Error('Invalid cell');
      values.set(ref, value); return value;
    } catch (error) { errors.set(ref, error.message); throw error; }
    finally { visiting.delete(ref); }
  }
  for (const ref of Object.keys(sheet.cells)) { try { get(ref); } catch { /* Display a clear error on affected cells only. */ } }
  return { values, errors, wholesaleLinked };
}
