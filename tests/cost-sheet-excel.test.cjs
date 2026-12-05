const {test}=require('node:test');
const assert=require('node:assert/strict');
const excel=import('../cost-sheet-excel.js'), core=import('../cost-sheet-core.js');
const sample={version:1,sections:[{id:'one',name:'One',productId:'p',rows:[{row:7,packing:'5 LTR JAR'}]}],cells:{
  E7:{kind:'source',section:'one',packing:'5 LTR JAR'}, F7:{kind:'formula',formula:'=E7*1.05'},
  G7:{kind:'input',value:'1'},H7:{kind:'input',value:'2'},I7:{kind:'formula',formula:'=F7-G7+H7'},
  J7:{kind:'input',value:'3'},K7:{kind:'input',value:'0'},L7:{kind:'formula',formula:'=I7+J7-K7'},M7:{kind:'input',value:'120'},
  M21:{kind:'input',value:'133'},T3:{kind:'input',value:'6'}
}};
const products=[{id:'p',city:'Rajkot',active:true}];
const rates=[{product_id:'p',city:'Rajkot',packing:'5 LTR JAR',rate:'100.10'}];
test('ranges ignore vacant cells, support mixed references and retain exact percentages',async()=>{
 const {Decimal,evaluateFormula:f}=await excel;
 const values={A1:'1.005',A3:'2.25',B2:'3'};
 const get=k=>Decimal.from(values[k]), exists=k=>Object.hasOwn(values,k);
 for(const [formula,expected] of [
  ['=ROUND(SUM($A$1:B3)*5%,4)','0.3128'],['=AVERAGE($A1:A$3)','1.6275'],['=COUNT(A1:B3)','3.0000'],
  ['=MAX(A1:B3)-MIN(A1:B3)','1.9950'],['=IF(B2>=3,ABS(-2.25),1/0)','2.2500'],
  ['=ROUNDUP(-1.011,2)','-1.0200'],['=ROUNDDOWN(-1.019,2)','-1.0100'],['=2^3+25%','8.2500']]){
  assert.equal(f(formula,get,exists).fixed(4),expected,formula);
 }
 assert.throws(()=>f('=1/0',get,exists)); assert.throws(()=>f('=NOTREAL(A1)',get,exists));
});
test('copy across packings shifts relative parts only and rejects out-of-range addresses',async()=>{
 const {translateFormula}=await excel;
 assert.equal(translateFormula('=SUM(E7:$G$9)+$J7+J$7','L7','M8'),'=SUM(F8:$G$9)+$J8+K$7');
 assert.throws(()=>translateFormula('=A1','L7','K7'));
});
test('formulas can replace base, freight, normal and derived costs and persist after reopening',async()=>{
 const {editCostCell,validateSheet,calculateSheet}=await core;
 let sheet=structuredClone(sample);
 for(const [ref,formula] of [['J7','=SUM(G7:H7)+$T$3'],['M7','=M21+0.01'],['T3','=H7*3'],['L7','=ROUND(I7+J7-K7,2)']])
   sheet=editCostCell(sheet,ref,formula,products,rates);
 const saved=validateSheet(JSON.parse(JSON.stringify(sheet)));
 const result=calculateSheet(saved,products,rates);
 assert.equal(result.values.get('L7').fixed(2),'115.11');assert.equal(result.values.get('M7').fixed(2),'133.01');
 assert.equal(result.wholesaleLinked.has('L7'),true);assert.equal(result.wholesaleLinked.has('M7'),false);
 saved.cells.H7.value='3';assert.equal(calculateSheet(saved,products,rates).values.get('L7').fixed(2),'120.11');
 assert.equal(calculateSheet(saved,products,[{...rates[0],rate:'100.11'}]).values.get('L7').fixed(2),'120.12');
});
test('invalid edits are atomic, unavailable Rajkot quotes remain linked and genuine denominators work',async()=>{
 const {editCostCell,calculateSheet}=await core, sheet=structuredClone(sample), original=JSON.stringify(sheet);
 for(const [ref,v] of [['J7','=L7'],['E7','655'],['J7','=Z81'],['J7','=1/0'],['J7','=SUM(J7:J9)']])
   assert.throws(()=>editCostCell(sheet,ref,v,products,rates));
 assert.equal(JSON.stringify(sheet),original);
 assert.doesNotThrow(()=>editCostCell(sheet,'J7','=1/(H7-G7)',products,rates));
 const next=editCostCell(sheet,'J7','=E7*5%',products,[]);
 assert.ok(calculateSheet(next,products,[]).errors.has('J7'));
});
