const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(process.env.VRCL_TEST_SOURCE_ROOT || path.join(__dirname, '..'));
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('all changed browser modules have valid module syntax', () => {
  for (const file of ['admin.html','users.html','customer-check.html']) {
    const match = read(file).match(/<script type="module">([\s\S]*?)<\/script>/);
    assert.ok(match, file + ' must contain a module script');
    new vm.SourceTextModule(match[1]);
  }
  new vm.SourceTextModule(read('customer.js'));
  new vm.SourceTextModule(read('rate-calculator.js'));
  new vm.SourceTextModule(read('packing-rate-reference.js'));
});

test('admin packing preview evaluates in strict browser module mode', () => {
  const admin=read('admin.html');
  const source=admin.slice(admin.indexOf('function evaluate('),admin.indexOf('function preview()'));
  const context=vm.createContext({
    rows:[{master:'LOOSE OIL RATE',formula:'MASTER*1.5',extra:123.224,shortage:0,round:1}],
    masterValue:()=>({value:1407,error:null}),st:()=>({}),findPacking:()=>-1,looseResolution:()=>({value:0}),
    isUdaanProduct:()=>false,calcFormula:(_formula,master)=>master*1.5,
    applyExtraCost:(value,extra)=>value+extra,applyOilShortage:value=>value,roundPackingValue:value=>Math.round(value)
  });
  vm.runInContext('"use strict";'+source+'\nthis.previewRate=evaluate(0).rate;',context);
  assert.equal(context.previewRate,2234);
});

test('admin exposes percentage and operator costing without changing stored field names', () => {
  const admin = read('admin.html');
  assert.match(admin, /import\{calcFormula,applyExtraCost,applyOilShortage,roundPackingValue,roundLooseValue\}/);
  assert.match(admin, /data-f="formula"[^>]+\+5%/);
  assert.match(admin, /type="text" inputmode="decimal" data-i="\$\{i\}" data-f="extra"/);
  assert.match(admin, /class="packingField"/);
  assert.match(admin, /class="oldRateField"/);
});

test('customer permission is selectable per city and enforced in database policies', () => {
  const users = read('users.html'), customer = read('customer.js');
  const migration = read('supabase/migrations/20260912134702_add_multi_city_customer_permissions.sql');
  assert.match(users, /CITY PERMISSION — ONE OR MORE/);
  assert.match(users, /allowed_cities:cities/);
  assert.match(customer, /allowed_cities/);
  assert.match(customer, /eq\('city',currentCity\)/);
  assert.match(migration, /products\.city = any\(p\.allowed_cities\)/);
  assert.match(migration, /rates\.city = any\(p\.allowed_cities\)/);
  assert.match(migration, /profiles_wholesaler_city_permission/);
});

test('rate check copies a WhatsApp-bold title and restored customer motion stays sharp and accessible', () => {
  const check = read('customer-check.html'), css = read('customer.css') + read('customer-restored.css');
  assert.match(check, /type="checkbox" id="revisedRate"/);
  assert.match(check, /copyProductRate\(button, supabase, requestedCity, \$\('revisedRate'\)\.checked\)/);

  assert.match(check, /@keyframes checkCardEnter/);
  assert.match(check, /prefers-reduced-motion/);
  assert.doesNotMatch(read('index.html'), /marketMotion|headingRight/);
  assert.match(read('index.html'), /class="srOnly" id="refreshStatus"/);
  assert.match(css, /@keyframes shelfRise/);
  assert.match(css, /@keyframes rateCardEnter/);
  assert.match(css, /Keep the accepted layout while rendering all product artwork and names sharply/);
  assert.match(css, /\.stripProduct[^}]+filter:none!important/);
  assert.match(css, /\.stripLabel[^}]+text-shadow:none!important/);
  assert.match(css, /drop-shadow/);
  assert.match(css, /prefers-reduced-motion/);
});

test('WhatsApp message preserves packing prices, blank lines and city-specific contact', async () => {
  const {formatRateMessage} = await import('../admin-rate-check-copy.js');
  const rows = [{packing:'15 KG',rate:'2034.00',narration:'Delivery terms'}, {packing:'1 LTR',rate:'125.60'}];
  const history = [{packing_rates: rows}, {packing_rates:[{packing:'15 KG',rate:2035},{packing:'1 LTR',rate:125.60}]}];
  for (const city of ['Rajkot','Ahmedabad','Udaan']) {
    for (const revised of [true,false]) {
      const text = formatRateMessage({city,name:'*PALM - JANUARY :-*',rows,history,revised,date:'18 December 2026'});
      const expected = ['JAY SIYARAM','*VISHWAS REFOILS & CONSUMER LIMITED*','18 December 2026'];
      if(city==='Ahmedabad') expected.push('CALL 9638377021 BHAVIK');
      if(revised) expected.push('','*Revised Rates*');
      expected.push('','*PALM - JANUARY :-  🔴 ↓*','','15 KG  2034.00','1 LTR  125.60','','TERMS & CONDITIONS','Delivery terms');
      assert.equal(text,expected.join('\n'));
    }
  }
});

test('markers compare published prices for the same packing, ignoring order, additions and removals', async () => {
  const {rateMarker} = await import('../admin-rate-check-copy.js');
  const row = (packing,rate) => ({packing,rate});
  const current = [row('TIN',100),row('POUCH',12.34),row('NEW',5)];
  const hist = (...snapshots) => snapshots.map(packing_rates=>({packing_rates}));
  assert.equal(rateMarker(current,hist(current,[row('POUCH',12.33),row('TIN',99),row('REMOVED',1200)])),'🟢 ↑');
  assert.equal(rateMarker(current,hist(current,[row('POUCH',12.35),row('TIN',99)])),'🟢 ↑  🔴 ↓');
  assert.equal(rateMarker(current,hist([row(' tin ',100.01)])),'🔴 ↓');
  for(const history of [[],hist(current),hist(current,current),hist([],current),hist(current,[row('NEWER',1)]),
    hist(current,[row('TIN',null),row('POUCH',0)]),hist(current,[row('TIN',50),row('TIN',10)])]) {
    assert.equal(rateMarker(current,history),'');
  }
});

test('older full backups keep single-city permissions during restore', () => {
  const migration = read('supabase/migrations/20260912134702_add_multi_city_customer_permissions.sql');
  assert.match(migration, /else array\[x\.city\]::text\[\]/);
  assert.match(migration, /allowed_cities = excluded\.allowed_cities/);
});
