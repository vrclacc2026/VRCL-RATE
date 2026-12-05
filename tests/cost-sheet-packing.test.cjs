const { test } = require('node:test');
const assert = require('node:assert/strict');

async function fixture() {
  const core = await import('../cost-sheet-core.js');
  const packing = await import('../cost-sheet-packing.js');
  const products = [{ id: 'p', city: 'Rajkot', active: true }];
  const rates = ['1 LTR POUCHES', '4 KG JAR'].map((name, i) => ({
    product_id: 'p', city: 'Rajkot', packing: name, rate: i ? '500.10' : '99.50'
  }));
  const blank = {version: 1, cells: {T3: {kind: 'input', value: '6'}}, sections: [
    {id: 'palm', name: 'Palm', productId: 'p', rows: []}
  ]};
  const fields = {packing: '1 LTR POUCH', discount: '0.5', freight: '1', margin: '3', special: '0', maruti: '120.25'};
  const sheet = packing.addCostPacking(blank, 'palm', fields);
  return {core, packing, products, rates, sheet, fields};
}
test('new packing reads the exact Rajkot quote, retains the selected Maruti base and survives reordering and reload', async () => {
  const {core, packing, products, rates, sheet, fields} = await fixture();
  assert.deepEqual(packing.availablePackings(sheet.sections[0], rates), ['4 KG JAR']);
  const added = packing.addCostPacking(sheet,'palm',{...fields,packing:'4 kg jar',base:'M4',factor:'4',offset:'-5.5'});
  const before = core.calculateSheet(added, products, rates);
  assert.equal(before.values.get('E5').fixed(2),'500.10');
  assert.equal(before.values.get('M5').fixed(2),'475.50');
  assert.equal(before.values.get('L5').fixed(2),'528.61');
  assert.equal(packing.movePacking(added,'palm',5,4),true);
  assert.deepEqual(added.sections[0].rows.map(r=>r.row),[5,4]);
  const reopened = core.validateSheet(JSON.parse(JSON.stringify(added)));
  const after = core.calculateSheet(reopened, products, rates);
  for (const [ref, value] of before.values) assert.ok(value.equals(after.values.get(ref)));
  reopened.cells.M4.value='125.25';
  assert.equal(core.calculateSheet(reopened, products, rates).values.get('M5').fixed(2),'495.50');
});
test('locks persist across save/load and invalid additions leave original cells untouched',async () => {
  const {packing,sheet,fields} = await fixture();
  const original = JSON.stringify(sheet);
  assert.throws(()=>packing.addCostPacking(sheet,'palm',{...fields,packing:'1 LTR POUCHES'}),/already exists/);
  assert.throws(()=>packing.addCostPacking(sheet,'palm',{...fields,packing:'4 KG JAR',freight:'bad'}));
  assert.equal(JSON.stringify(sheet),original);
  packing.setLock(sheet,'palm','packing',true);
  const reopened = JSON.parse(JSON.stringify(sheet));
  assert.equal(packing.movePacking(reopened,'palm',4,5),false);
  assert.throws(()=>packing.addCostPacking(reopened,'palm',{...fields,packing:'4 KG JAR'}),/Unlock packing/);
});
