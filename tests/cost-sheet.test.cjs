const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const core = import('../cost-sheet-core.js');
const store = import('../cost-sheet-store.js');
function fixture() {
  return { version: 1, sections: [{id:'test',name:'Test oil',productId:'p',rows:[{row:1,packing:'1 LTR POUCH'}]}], cells: {
    E1:{kind:'source',section:'test',packing:'1 LTR POUCH'},F1:{kind:'formula',formula:'=E1*1.05'},
    G1:{kind:'input',value:'0.5'},H1:{kind:'input',value:'0.5'},I1:{kind:'formula',formula:'=F1-G1+H1'},
    J1:{kind:'input',value:'2'},K1:{kind:'input',value:'0'},L1:{kind:'formula',formula:'=I1+J1-K1'},M1:{kind:'input',value:'110'},
    M2:{kind:'formula',formula:'=M1*5+20'},M3:{kind:'formula',formula:'=M1/2+1.5'}
  }};
}
const products = [{id:'p',name:'Test oil',city:'Rajkot',active:true}];
const rate = amount => [{product_id:'p',city:'Rajkot',packing:'1 LTR POUCH',rate:amount}];
test('decimal math keeps intermediate half-paise and uses Excel half-away rounding', async () => {
  const {Decimal,evaluateFormula}=await core;
  assert.equal(Decimal.from('12.1').mul('1.05').fixed(2),'12.71');
  assert.equal(Decimal.from('1.005').fixed(2),'1.01');
  assert.equal(Decimal.from('-1.005').fixed(2),'-1.01');
  assert.equal(Decimal.from('0.1').add('0.2').fixed(2),'0.30');
  assert.equal(evaluateFormula('=ROUND(12.5,0)',()=>{}).fixed(2),'13.00');
  assert.equal(evaluateFormula('=ROUND(-12.5,0)',()=>{}).fixed(2),'-13.00');
  assert.equal(evaluateFormula('=ROUND(123.5,-1)',()=>{}).fixed(2),'120.00');
  assert.equal(evaluateFormula('=(2+3)*4/2',()=>{}).fixed(2),'10.00');
  assert.throws(()=>evaluateFormula('=alert(1)',()=>{}));
  assert.throws(()=>evaluateFormula('=1/0',()=>{}));
});
test('changing saved Rajkot rate recalculates GST and final without modifying Maruti inputs', async () => {
  const {calculateSheet,validateSheet}=await core, sheet=validateSheet(fixture());
  const before=calculateSheet(sheet,products,rate('100.10')), after=calculateSheet(sheet,products,rate('100.11'));
  assert.equal(before.values.get('L1').fixed(2),'107.11');
  assert.equal(after.values.get('L1').fixed(2),'107.12');
  assert.equal(after.values.get('M1').fixed(2),'110.00');
  assert.equal(after.values.get('E1').fixed(2),'100.11');
});
test('yellow base cells propagate to packing formulas independently from costs', async () => {
  const {calculateSheet}=await core,sheet=fixture();sheet.cells.M1.value='120.25';
  const r=calculateSheet(sheet,products,rate('100'));
  assert.equal(r.values.get('M2').fixed(2),'621.25');assert.equal(r.values.get('M3').fixed(2),'61.63');
  assert.equal(r.values.get('L1').fixed(2),'107.00');
});
test('missing quotes do not become zero or leak another city/product rate', async () => {
  const {calculateSheet}=await core;
  for(const rates of [[],rate(0),rate(null),[{...rate(99)[0],city:'Ahmedabad'}],[{...rate(99)[0],product_id:'other'}]]) {
    const result=calculateSheet(fixture(),products,rates);assert.ok(result.errors.has('E1'));assert.ok(result.errors.has('L1'));assert.equal(result.values.get('M1').fixed(2),'110.00');
  }
  assert.ok(calculateSheet(fixture(),[{...products[0],active:false}],rate(99)).errors.has('E1'));
});
test('packing aliases accept shared jar/bucket only when saved rates are identical', async () => {
  const {savedWholesale,costPacking}=await core;
  const rows=['15 LTR TAP JAR','15 LTR BUCKET'].map(packing=>({...rate('200.00')[0],packing}));
  assert.equal(savedWholesale(products,rows,'p','15 LTR JAR / BUCKET').fixed(2),'200.00');
  rows[1].rate='200.01';assert.throws(()=>savedWholesale(products,rows,'p','15 LTR JAR/BUCKET'),/Different saved rates/);
  rows[1].rate=0;assert.equal(savedWholesale(products,rows,'p','15 LTR JAR/BUCKET').fixed(2),'200.00');
  assert.equal(costPacking('15KG OLD TIN'),'15 KG S TIN');assert.equal(costPacking('170 GM BOT'),'170 GM BOTTLE');
  assert.equal(costPacking('1 LTR POUCHES'),'1 LTR POUCH');
  assert.notEqual(costPacking('4 KG JAR'),costPacking('5 LTR JAR'));
});
test('cycles, blank inputs and invalid imports fail visibly', async () => {
  const {calculateSheet,validateSheet}=await core,sheet=fixture();
  sheet.cells.M1={kind:'formula',formula:'=M2'};assert.ok(calculateSheet(sheet,products,rate(100)).errors.has('M1'));
  sheet.cells.M1={kind:'input',value:''};assert.throws(()=>validateSheet(sheet));assert.ok(calculateSheet(sheet,products,rate(100)).errors.has('M2'));
  sheet.cells.M1={kind:'input',value:'-1'};assert.throws(()=>validateSheet(sheet));
  assert.throws(()=>validateSheet({...fixture(),version:2}));
});
function mockClient(response) {
  const calls=[];return {calls,from(table){calls.push(['table',table]);const q={};
    for(const method of ['select','eq','insert','update','maybeSingle','abortSignal'])q[method]=(...args)=>{calls.push([method,...args]);return q;};
    q.then=(resolve,reject)=>Promise.resolve(response).then(resolve,reject);return q;}};
}
test('save touches only separate cost key and checks the exact previously read revision', async () => {
  const {saveCostSheet}=await store,sheet=fixture(),client=mockClient({data:{value:sheet,updated_at:'new'},error:null});
  await saveCostSheet(client,sheet,'old','admin');
  assert.deepEqual(client.calls.filter(c=>c[0]==='table'),[['table','admin_state']]);
  assert.ok(client.calls.some(c=>c[0]==='eq'&&c[1]==='key'&&c[2]==='maruti_cost_sheet_v1'));
  assert.ok(client.calls.some(c=>c[0]==='eq'&&c[1]==='updated_at'&&c[2]==='old'));
  assert.ok(!client.calls.some(c=>c[0]==='insert'));
});
test('concurrent saves and duplicate first initialization cannot overwrite another admin', async () => {
  const {saveCostSheet}=await store;
  await assert.rejects(saveCostSheet(mockClient({data:null,error:null}),fixture(),'old','admin'),/Another admin/);
  const client=mockClient({data:null,error:{code:'23505'}});
  await assert.rejects(saveCostSheet(client,fixture(),null,'admin'),/Another admin/);
  assert.ok(client.calls.some(c=>c[0]==='insert'));assert.ok(!client.calls.some(c=>c[0]==='update'));
});
test('failed writes and changed server values are never reported as saved', async () => {
  const {saveCostSheet}=await store;
  await assert.rejects(saveCostSheet(mockClient({data:null,error:new Error('offline')}),fixture(),'old','admin'),/offline/);
  await assert.rejects(saveCostSheet(mockClient({data:{value:{}},error:null}),fixture(),'old','admin'),/verification failed/);
});
test('admin navigation exposes the page once without changing existing poster links', () => {
  const admin=fs.readFileSync(path.join(__dirname,'../admin.html'),'utf8');assert.equal((admin.match(/href="\.\/cost-sheet\.html"/g)||[]).length,1);
  const source=fs.readFileSync(path.join(__dirname,'../cost-sheet.js'),'utf8');assert.ok(!/from\(['"]rates['"]\)\.(?:insert|update|upsert|delete)/.test(source));
  assert.ok(!source.includes('admin_formula_state_v1'));
});
