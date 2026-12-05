import { costPacking, Decimal, validateSheet } from './cost-sheet-core.js?v=20261205-fx1';

export const editGroups = ['packing', 'source', ...'FGHIJKLMOR'];
export function isLocked(sheet, scope, group) {
  const locks = sheet?.editLocks;
  if (!locks || !Object.hasOwn(locks, scope)) return false;
  const state = locks[scope];
  if (state && Object.hasOwn(state, group)) return state[group] === true;
  // Previously saved Lock all settings also protect newly editable formula columns.
  return ['F','I','L','R'].includes(group) && ['packing','source','G','H','J','K','M','O'].every(key => state?.[key] === true);
}
export function setLock(sheet, scope, group, value) {
  const locks = sheet.editLocks ?? {};
  const previous = Object.hasOwn(locks, scope) ? locks[scope] : {};
  sheet.editLocks = { ...locks, [scope]: { ...previous, [group]: value } };
}
export function availablePackings(section, rates) {
  const used = new Set(section.rows.map(row => costPacking(row.packing)));
  const packs = rates.filter(rate => rate.city === 'Rajkot' && rate.product_id === section.productId)
    .map(rate => costPacking(rate.packing)).filter(name => name && !used.has(name));
  return [...new Set(packs)];
}
function amount(value, signed = false) {
  const decimal = Decimal.from(value);
  if ((!signed && decimal.n < 0n) || decimal.n > 1000000000n * decimal.d || decimal.n < -1000000000n * decimal.d)
    throw new Error('Enter an amount within the permitted range.');
  return String(value).trim();
}
export function addCostPacking(sheet, sectionId, fields) {
  const section = sheet.sections.find(s => s.id === sectionId);
  if (!section || isLocked(sheet, sectionId, 'packing')) throw new Error('Unlock packing first.');
  const packing = costPacking(fields.packing);
  if (!packing || packing.length > 60) throw new Error('Enter a packing name (up to 60 characters).');
  if (section.rows.some(r => costPacking(r.packing) === packing)) throw new Error('This packing already exists for this product.');
  const row = 1 + Math.max(...Object.keys(sheet.cells).map(ref => Number(ref.match(/\d+$/)[0])));
  const input = value => ({ kind: 'input', value: amount(value) });
  const formula = expression => ({ kind: 'formula', formula: '=' + expression });
  let maruti;
  if (fields.base) {
    if (!section.rows.some(r => 'M' + r.row === fields.base) || sheet.cells[fields.base]?.kind !== 'input')
      throw new Error('Choose a Maruti base from this product.');
    maruti = formula(fields.base + '*' + amount(fields.factor) + '+(' + amount(fields.offset, true) + ')');
  } else maruti = input(fields.maruti);
  const total = 'I' + row + '+J' + row + '-K' + row;
  const cells = {
    E: { kind: 'source', section: sectionId, packing },
    F: formula('E' + row + '*1.05'), G: input(fields.discount), H: input(fields.freight),
    I: formula('F' + row + '-G' + row + '+H' + row), J: input(fields.margin),
    K: input(fields.special), L: formula(fields.round ? 'ROUND(' + total + ',0)' : total), M: maruti
  };
  const next = { ...sheet, cells: { ...sheet.cells }, sections: sheet.sections.map(s => s === section
    ? { ...s, rows: [...s.rows, { row, packing }] } : s) };
  for (const [col, cell] of Object.entries(cells)) next.cells[col + row] = cell;
  return validateSheet(next);
}

// Move display entries only. All Excel references retain their original row numbers.
export function movePacking(sheet, sectionId, row, target) {
  const section = sheet.sections.find(s => s.id === sectionId);
  if (!section || isLocked(sheet, sectionId, 'packing')) return false;
  const from = section.rows.findIndex(r => r.row === row);
  const to = section.rows.findIndex(r => r.row === target);
  if (from < 0 || to < 0 || from === to) return false;
  section.rows.splice(to, 0, ...section.rows.splice(from, 1));
  return true;
}
