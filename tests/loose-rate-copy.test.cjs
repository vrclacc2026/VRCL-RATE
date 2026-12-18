const {test} = require('node:test');
const assert = require('node:assert/strict');

test('only a copied, published loose price determines the next mark for that admin/product/city',async t=>{
  const {copyProductRate}=await import('../admin-rate-check-copy.js');
  const saved=new Map(), output=[];
  let pack=200, uid='admin', cityName, prod='p', loose='1000', preceding='990', master='MASTER', sourceId='m', failCopy=false;
  let regularHistory=true;
  const observedWrites=[];
  const nativeNav=Object.getOwnPropertyDescriptor(globalThis,'navigator');
  const nativeTimer=globalThis.setTimeout;
  Object.defineProperty(globalThis,'navigator',{configurable:true,value:{clipboard:{
    async writeText(text){if(failCopy)throw Error('no clipboard');output.push(text)}
  }}});
  globalThis.setTimeout=fn=>{fn();};
  t.after(()=>{if(nativeNav)Object.defineProperty(globalThis,'navigator',nativeNav);else delete globalThis.navigator;globalThis.setTimeout=nativeTimer;});
  const snapshot=(n,at)=>({loose_rate:n,loose_unit:'10 KG',packing_source:'Rajkot / '+master,changed_at:at});
  const client={
    auth:{getSession:async()=>({data:{session:{user:{id:uid}}}})},
    from(table){
      let cols,payload,asOf;const filters={};
      const q={
        select(v){cols=v;return q},eq(k,v){filters[k]=v;return q},order(){return q},limit(){return q},
        lte(k,v){asOf=v;return q},insert(v){payload=v;return q},update(v){payload=v;return q},
        maybeSingle(){return q},then(ok,bad){
          let data;
          if(table==='admin_state'){
            const key=filters.key||payload?.key;
            assert.ok(key.startsWith('rate_check_last_copy_v1:'+uid+':'+cityName+':'));
            const old=saved.get(key);
            if(payload){
              assert.ok(!old || old.updated_at===filters.updated_at);
              saved.set(key,payload);observedWrites.push(key);
            }
            data=payload||old||null;
          }else if(table==='products' && asOf){
            assert.equal(filters.city,'Rajkot');assert.equal(filters.name,master);
            data=[{id:sourceId,rate_history:[snapshot(asOf==='v2'?loose:preceding,asOf)]}];
          }else{
            assert.ok(cols.includes('loose_rate:snapshot->>loose_rate'));assert.ok(!cols.includes('snapshot->rates'));
            assert.equal(filters.city,cityName);assert.equal(filters['rate_history.city'],cityName);assert.equal(filters.id,prod);
            data={name:'PALM',rates:[{rate:pack,packing:'TIN'}],rate_history:regularHistory?[
              snapshot(cityName==='Udaan'?'0':loose,'v2'),snapshot(cityName==='Udaan'?'0':preceding,'v1')]:[]};
          }
          return Promise.resolve({data}).then(ok,bad);
        }
      };return q;
    }
  };
  async function copy(city='Rajkot',revised=false){
    cityName=city;
    const before=output.length,button={dataset:{copy:prod},isConnected:true,disabled:false,textContent:'COPY'};
    await copyProductRate(button,client,city,revised);
    if(failCopy){assert.equal(output.length,before);return;}
    assert.equal(output.length,before+1);const text=output.at(-1);
    assert.ok(text.includes('\n\nTIN  '+pack+'\n'));assert.equal(text.includes('*Revised Rates*'),revised);
    return text.split('\n').find(x=>x.startsWith('*PALM'));
  }
  assert.equal(await copy(),'*PALM  🟢 ↑*');
  pack=150;assert.equal(await copy('Rajkot',true),'*PALM*');
  loose='1000.000';assert.equal(await copy(),'*PALM*');assert.equal(observedWrites.length,1);
  loose='999.99999999999999';failCopy=true;await copy();assert.equal(observedWrites.length,1);
  failCopy=false;assert.equal(await copy(),'*PALM  🔴 ↓*');assert.equal(await copy(),'*PALM*');
  loose='999.99999999999998';assert.equal(await copy(),'*PALM  🔴 ↓*');
  prod='p2';assert.equal(await copy(),'*PALM  🟢 ↑*');
  prod='p';assert.equal(await copy('Ahmedabad'),'*PALM  🟢 ↑*');
  uid='another-admin';assert.equal(await copy(),'*PALM  🟢 ↑*');
  assert.equal(await copy('Udaan'),'*PALM  🟢 ↑*');
  pack=201;assert.equal(await copy('Udaan'),'*PALM*');
  loose='995';assert.equal(await copy('Udaan'),'*PALM  🔴 ↓*');
  sourceId='other-master';loose='1200';assert.equal(await copy('Udaan'),'*PALM*');
  regularHistory=false;assert.equal(await copy(),'*PALM*');
  regularHistory=true;loose='0';assert.equal(await copy(),'*PALM*');
});
