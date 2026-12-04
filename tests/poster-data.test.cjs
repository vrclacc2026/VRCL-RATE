const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const context = vm.createContext({});
vm.runInContext(fs.readFileSync(path.join(__dirname, '../poster-data.js'), 'utf8').replace(/^export /gm, '') +
  '\nthis.api = {posterProducts, buildPoster, formatRate};', context);
const {posterProducts, buildPoster, formatRate} = context.api;
const product = (id, name = id, city = 'Ahmedabad') => ({id, name, city});
const rate = (product_id, packing, value, city = 'Ahmedabad') => ({product_id, packing, rate:value, city});
const products = [product('p', 'PALM'), product('s', 'SOYA')];
const make = (rates, ids = ['p'], ps = products) => buildPoster(ps, rates, new Set(ids));
const cell = (model, id, pack) => model.rows.find(p => p.id === id).values[model.columns.indexOf(pack)];

test('the eleven approved columns include 4 KG JAR after 5 LTR JAR, independent of saved packing order', () => {
  const model = make([rate('p','4 KG JAR',900),rate('p','15 LTR BUCKET',800),rate('p','15 LTR TAP JAR',700),
    rate('p','15 KG NEW TIN',2650),rate('p','1 LTR BOTTLE',145)]);
  assert.equal(model.columns.join('|'), '15 KG N TIN|15 KG S TIN|15 LTR N TIN|15 LTR S TIN|5 LTR JAR|4 KG JAR|2 LTR JAR|1 LTR BOTTLE|1 LTR POUCH|500 ML BOTTLE|500 ML POUCH');
  assert.equal(model.rows[0].values.join('|'), '2650|—|—|—|—|900.00|—|145.00|—|—|—');
});
test('aliases preserve container, weight, volume, N and S; price precision is preserved', () => {
  const model = make([rate('p','15kgs-old-tin',2501.25),rate('p','15 LITRES NEW TIN',2010),
    rate('p','15LTR S TIN',2005),rate('p','1L Botel',142.05),rate('p','500ml bottle',74.4),
    rate('p','500 ml pouches',70.10),rate('p','5Ltr Jar',888),rate('p','2 Liters Jar',304)]);
  assert.equal(model.rows[0].values.join('|'), '—|2501.25|2010|2005|888.00|—|304.00|142.05|—|74.40|70.10');
});
test('every paise value from 0.01 through 5000.00 is rendered without a one-paise difference', () => {
  for (let paise = 1; paise <= 500000; paise++) {
    const saved = (paise / 100).toFixed(2);
    assert.equal(formatRate(saved, '1 LTR BOTTLE'), saved);
  }
  for (const saved of ['0.01', '9999999999.98', '9999999999.99']) {
    assert.equal(formatRate(saved, '1 LTR BOTTLE'), saved);
  }
});
test('product ID, selected product, active state and Ahmedabad city all have to match', () => {
  const ps = [product('p','PALM NOV'),product('s','PALM DEC'),product('r','PALM RAJ','Rajkot'),{...product('off'),active:false}];
  const rs = [rate('p','1 L POUCH',140),rate('s','1 L POUCH',150),rate('p','1 L POUCH',500,'Rajkot'),
    rate('r','1 L POUCH',650),rate('off','1 L POUCH',700)];
  assert.equal(posterProducts(ps).length,2);
  const m = make(rs,['s','r','off'],ps);
  assert.equal(m.rows.length,1); assert.equal(cell(m,'s','1 LTR POUCH'),'150.00');
  assert.equal(make(rs,[],ps).rows.length,0);
});
test('missing or zero pack is a dash; entirely unquoted or ineligible rows disappear', () => {
  const m = make([rate('p','15 KG N TIN',2350),rate('p','1 L POUCH',null),rate('p','5 L JAR',0),
    rate('s','15 LTR BUCKET',2900),rate('s','15 KG N TIN','')],['p','s']);
  assert.equal(m.rows.length,1); assert.equal(cell(m,'p','5 LTR JAR'),'—'); assert.equal(cell(m,'p','1 LTR POUCH'),'—');
  assert.equal(make([rate('s','15 KG S TIN','0.00')],['s']).rows.length,0);
});
test('only selected supported rates can block export due to ambiguity or invalid prices', () => {
  const rs = [rate('s','15 KG N TIN',1),rate('s','15 KG NEW TIN',2),rate('p','1 L POUCH',135),rate('p','15 LTR BUCKET','invalid')];
  assert.equal(make(rs).rows.length,1);
  assert.throws(() => make(rs,['s']), /Conflicting saved rates/);
  assert.throws(() => make([rate('p','1 L POUCH','invalid')]), /Invalid saved rate/);
  assert.throws(() => formatRate(-10,'1 LTR BOTTLE'), /Invalid/);
});

test('4 KG rates stay exact and city-specific, refresh from saved values, and never derive from 5 LTR', () => {
  const ps = [product('p','PALM'), product('r','PALM','Rajkot')];
  const rs = [rate('p','4kgs jar','512.37'),rate('p','5 LTR JAR','629.00'),
    rate('r','4KG JAR','518.09','Rajkot'),rate('r','5 LTR JAR','632.50','Rajkot')];
  const ahd = () => buildPoster(ps,rs,new Set(['p','r']),'Ahmedabad');
  const raj = () => buildPoster(ps,rs,new Set(['p','r']),'Rajkot');
  assert.equal(cell(ahd(),'p','4 KG JAR'),'512.37');
  assert.equal(cell(raj(),'r','4 KG JAR'),'518.09');
  rs[0].rate='519.01';
  assert.equal(cell(ahd(),'p','4 KG JAR'),'519.01');
  assert.equal(cell(raj(),'r','4 KG JAR'),'518.09');
  rs[0].rate=0;
  assert.equal(cell(ahd(),'p','4 KG JAR'),'—');
  rs[0].packing='4 LTR JAR';
  assert.equal(cell(ahd(),'p','4 KG JAR'),'—');
  assert.equal(make([rate('p','4 KG JAR','501.01')]).rows.length,1);
  assert.throws(() => make([rate('p','4 KG JAR','invalid')]), /Invalid saved rate/);
  assert.throws(() => make([rate('p','4 KG JAR','501.01'),rate('p','4kgs jar','501.02')]), /Conflicting saved rates/);
});
test('a fresh snapshot reflects edited, removed and renamed rates without retaining old cells', () => {
  const rs = [rate('p','15kg n tin',2220),rate('p','1 L pouch',120.25)];
  assert.equal(cell(make(rs),'p','15 KG N TIN'),'2220');
  rs[0].rate = 2233; rs[1].packing = '500 ml pouch';
  const m = make(rs); assert.equal(cell(m,'p','15 KG N TIN'),'2233'); assert.equal(cell(m,'p','1 LTR POUCH'),'—');
  assert.equal(cell(m,'p','500 ML POUCH'),'120.25'); assert.equal(make([]).rows.length,0);
});

test('Rajkot and Ahmedabad keep independent rates, product IDs and sale terms', () => {
  const ps = [product('common', 'PALM'),product('common', 'PALM', 'Rajkot'),product('r', 'SOYA', 'Rajkot')];
  const rows = [
    {...rate('common','1 L POUCH',110), narration:'Ahmedabad note'},
    {...rate('common','1 L POUCH',150,'Rajkot'), narration:'Rajkot terms'},
    {...rate('r','15 KG S TIN',2300,'Rajkot'), narration:'Second product terms'}
  ];
  const raj = buildPoster(ps,rows,new Set(['common','r']),'Rajkot');
  assert.equal(raj.city,'Rajkot'); assert.equal(raj.rows.length,2); assert.equal(cell(raj,'common','1 LTR POUCH'),'150.00');
  assert.equal(raj.terms.join('|'),'PALM — Rajkot terms|SOYA — Second product terms');
  const ahd = buildPoster(ps,rows,new Set(['common','r']),'Ahmedabad');
  assert.equal(cell(ahd,'common','1 LTR POUCH'),'110.00'); assert.equal(ahd.rows.length,1); assert.equal(ahd.terms.length,0);
});
