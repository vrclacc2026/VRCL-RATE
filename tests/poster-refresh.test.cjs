const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const vm=require('node:vm');const path=require('node:path');
async function setup(initialSelection = ['p']){
 const nodes=new Map(),events={},callbacks={},timers=[],renders=[];
 function node(){const classes=new Set();return{hidden:false,disabled:false,textContent:'',value:'standard',classList:{toggle(c,on){on?classes.add(c):classes.delete(c)},contains(c){return classes.has(c)}},append(){},replaceChildren(){},querySelectorAll(){return []},addEventListener(){},createTHead(){return{insertRow:node}},createTBody(){return{insertRow:node}},insertCell:node,getContext(){return{drawImage(){}}},toBlob(fn){fn({size:100})},remove(){},click(){}};}
 const state={rates:[{product_id:'p',city:'Ahmedabad',packing:'15 KG N TIN',rate:2234}],products:[{id:'p',name:'PALM OCTOBER',city:'Ahmedabad',sort_order:1}],error:null,role:'admin',reads:0,gate:null};
 const client={auth:{async getSession(){return{data:{session:{user:{id:'admin'}}}}},onAuthStateChange(fn){callbacks.auth=fn}},removeChannel(){},channel(){const ch={on(type,filter,fn){callbacks[filter.table]=fn;return ch},subscribe(){return ch}};return ch},from(table){const b={select(){return b},eq(){return b},order(){return b},limit(){return b},single(){return b},abortSignal(){return b},then(resolve,reject){return(async()=>{if(table==='profiles')return{data:{role:state.role,active:true}};state.reads++;if(state.gate)await state.gate;return{data:state[table],error:state.error}})().then(resolve,reject)}};return b}};
 const storage=new Map([['vrcl-poster-ahmedabad-products-v1:admin',JSON.stringify(initialSelection)]]);
 const context=vm.createContext({URLSearchParams,localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)},createClient:()=>client,SUPABASE_URL:'',SUPABASE_ANON_KEY:'',AbortSignal,Image:class{decode(){return Promise.resolve()}},Date,Promise,Map,Set,console,URL:{createObjectURL(){return'blob:test'},revokeObjectURL(){}},document:{hidden:false,getElementById(id){if(!nodes.has(id))nodes.set(id,node());return nodes.get(id)},createElement:node,body:node(),addEventListener(k,fn){events[k]=fn}},window:{location:{search:''},addEventListener(k,fn){events[k]=fn}},setInterval(fn,ms){timers.push({fn,ms})},setTimeout(fn,ms){timers.push({fn,ms});return timers.length},clearTimeout(){},renderPoster(c,a,m){renders.push(m);c.width=3072;c.height=2048}});
 context.loadRajkotAssets = async () => ({});
 const data=fs.readFileSync(path.join(__dirname,'../poster-data.js'),'utf8').replace(/^export /gm,'');vm.runInContext(data,context);
 const source=fs.readFileSync(path.join(__dirname,'../poster.js'),'utf8').replace(/^import .*;\n/gm,'');
 await vm.runInContext('(async()=>{'+source+'\nthis.api={refresh,lock};})()',context);
 return{state,nodes,events,callbacks,timers,renders,storage,api:context.api};
}
test('initial saved data loads, realtime queues a refresh, and 15-second fallback exists',async()=>{
 const h=await setup();assert.equal(h.renders.at(-1).rows[0].values[0],'2234');assert.equal(h.nodes.get('download').disabled,false);
 assert.ok(h.timers.find(t=>t.ms===15000));h.state.rates[0].rate=2244;h.callbacks.rates();await h.timers.find(t=>t.ms===350).fn();await h.api.refresh();assert.equal(h.renders.at(-1).rows[0].values[0],'2244');
});
test('failed refresh hides preview, disables export, and recovery loads fresh values',async()=>{
 const h=await setup();h.state.error=new Error('Network offline');assert.equal(await h.api.refresh(),false);assert.equal(h.nodes.get('download').disabled,true);assert.equal(h.renders.length,1);assert.equal(h.nodes.get('preview').hidden,true);
 h.state.error=null;h.state.rates[0].rate=2254;assert.equal(await h.api.refresh(),true);assert.equal(h.nodes.get('download').disabled,false);assert.equal(h.renders.at(-1).rows[0].values[0],'2254');
});
test('download always reads the server again; a failed verification prevents export',async()=>{
 const h=await setup();const before=h.state.reads;await h.nodes.get('download').onclick();assert.ok(h.state.reads>before);
 h.state.error=new Error('API unavailable');await h.nodes.get('download').onclick();assert.equal(h.nodes.get('download').disabled,true);
});
test('revoked admin role hides the poster and blocks downloads',async()=>{
 const h=await setup();h.state.role='wholesaler';assert.equal(await h.api.refresh(),false);assert.equal(h.nodes.get('preview').hidden,true);assert.equal(h.nodes.get('login').hidden,false);assert.equal(h.nodes.get('download').disabled,true);
});
test('logout while data is in flight cannot reveal the poster afterward',async()=>{
 const h=await setup();let release;h.state.gate=new Promise(r=>release=r);const pending=h.api.refresh();await new Promise(r=>setImmediate(r));h.callbacks.auth('SIGNED_OUT');release();await pending;
 assert.equal(h.nodes.get('preview').hidden,true);assert.equal(h.renders.length,1);assert.equal(h.nodes.get('download').disabled,true);
});
test('new products stay unselected; selecting, clearing and empty rates apply to both preview and export', async () => {
 const h = await setup([]);
 assert.equal(h.renders.length,0); assert.equal(h.nodes.get('download').disabled,true);
 h.nodes.get('selectAll').onclick();
 assert.equal(h.renders.at(-1).rows.length,1);
 h.state.products.push({id:'sun',name:'SUNFLOWER',city:'Ahmedabad'});
 h.state.rates.push({product_id:'sun',city:'Ahmedabad',packing:'1 L POUCH',rate:150});
 await h.api.refresh(); assert.equal(h.renders.at(-1).rows.length,1);
 h.nodes.get('selectAll').onclick(); assert.equal(h.renders.at(-1).rows.length,2);
 h.state.rates[1].rate = 0;
 await h.api.refresh(); assert.equal(h.renders.at(-1).rows.length,1);
 h.nodes.get('clear').onclick(); assert.equal(h.nodes.get('preview').hidden,true);
 assert.equal(h.nodes.get('download').disabled,true);
 assert.equal(h.storage.get('vrcl-poster-ahmedabad-products-v1:admin'),'[]');
});
test('deleted or deactivated selected products cannot be downloaded', async () => {
 const h = await setup(); h.state.products[0].active = false;
 await h.api.refresh(); assert.equal(h.nodes.get('preview').hidden,true); assert.equal(h.nodes.get('download').disabled,true);
 h.state.products = []; await h.api.refresh(); assert.equal(h.nodes.get('download').disabled,true);
});
test('admin and rate check navigation expose the poster link exactly once on rate check', () => {
 const admin = fs.readFileSync(path.join(__dirname,'../admin.html'),'utf8');
 const check = fs.readFileSync(path.join(__dirname,'../customer-check.html'),'utf8');
 assert.equal((admin.match(/href="\.\/poster\.html"/g)||[]).length,0);
 assert.equal((check.match(/href="\.\/poster\.html"/g)||[]).length,1);
 assert.equal((check.match(/href="\.\/poster\.html\?city=Rajkot"/g)||[]).length,1);
 assert.ok(!admin.includes('poster.html'));
});
