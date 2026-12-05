const {test}=require('node:test'), assert=require('node:assert/strict'), fs=require('node:fs'), vm=require('node:vm'), path=require('node:path');
async function setup(){
 const core=await import('../cost-sheet-core.js'), storage=await import('../cost-sheet-store.js');
 const packing = await import('../cost-sheet-packing.js'), editor = await import('../cost-sheet-editor.js');
 const nodes=new Map(), timers=[],callbacks={};
 function node(){const classes=new Set();return{children:[],dataset:{},hidden:false,disabled:false,value:'all',textContent:'',classList:{toggle(c,on){on?classes.add(c):classes.delete(c)}},append(...els){this.children.push(...els)},replaceChildren(...els){this.children=els},addEventListener(k,f){this[k]=f},setAttribute(){},createTHead(){const x=node();this.append(x);return x},createTBody(){const x=node();this.append(x);return x},insertRow(){const x=node();this.append(x);return x},querySelectorAll(){return []}};}
 const sheet={version:1,sections:[{id:'test',name:'Test',productId:'p',rows:[{row:1,packing:'1 LTR POUCH'}]}],cells:{E1:{kind:'source',section:'test',packing:'1 LTR POUCH'},F1:{kind:'formula',formula:'=E1*1.05'},G1:{kind:'input',value:'0'},H1:{kind:'input',value:'1'},I1:{kind:'formula',formula:'=F1-G1+H1'},J1:{kind:'input',value:'2'},K1:{kind:'input',value:'0'},L1:{kind:'formula',formula:'=I1+J1-K1'},M1:{kind:'input',value:'120'}}};
 const state={session:{user:{id:'admin'}},role:'admin',active:true,products:[{id:'p',name:'Test',city:'Rajkot',active:true}],rates:[{product_id:'p',city:'Rajkot',packing:'1 LTR POUCH',rate:100}],stored:{key:core.COST_STATE_KEY,value:sheet,updated_at:'v1'},error:null,gate:null};
 const client={auth:{async getSession(){return{data:{session:state.session}}},onAuthStateChange(fn){callbacks.auth=fn}},channel(){const c={on(type,filter,fn){callbacks[filter.table]=fn;return c},subscribe(){return c}};return c},removeChannel(){},from(table){const q={};for(const m of ['select','eq','order','single','maybeSingle','abortSignal'])q[m]=()=>q;q.then=(resolve,reject)=>(async()=>{if(table==='profiles')return{data:{role:state.role,active:state.active}};if(state.gate)await state.gate;return{data:table==='admin_state'?state.stored:state[table],error:state.error}})().then(resolve,reject);return q}};
 const context=vm.createContext({...core,...storage,...packing,...editor,createClient:()=>client,SUPABASE_URL:'',SUPABASE_ANON_KEY:'',AbortSignal,Option:function(text,value){return{textContent:text,value}},Date,Promise,Map,Set,console,document:{hidden:false,getElementById(id){if(!nodes.has(id))nodes.set(id,node());return nodes.get(id)},createElement:node,addEventListener(){}},window:{addEventListener(){},confirm(){return true}},setInterval(fn,ms){timers.push({fn,ms})},setTimeout(fn,ms){timers.push({fn,ms});return timers.length},clearTimeout(){}});
 const source=fs.readFileSync(path.join(__dirname,'../cost-sheet.js'),'utf8').replace(/^import .*;\n/gm,'');
 await vm.runInContext('(async()=>{'+source+'\nthis.api={refresh,lock,get:()=>({sheet,dirty,conflict,fresh,userId,outputs})};})()',context);
 return{state,nodes,timers,callbacks,api:context.api};
}
test('admin gets live costing, realtime refresh and a 15-second fallback',async()=>{
 const h=await setup();assert.equal(h.nodes.get('workspace').hidden,false);assert.equal(h.api.get().outputs.get('L1')[0].span.textContent,'108.00');
 h.state.rates[0].rate=110;await h.api.refresh();assert.equal(h.api.get().outputs.get('L1')[0].span.textContent,'118.50');
 assert.ok(h.callbacks.rates);assert.ok(h.timers.some(t=>t.ms===15000));
});
test('failed rate refresh hides stale derived totals and preserves the admin draft',async()=>{
 const h=await setup();h.nodes.get('workspace').input({target:{dataset:{cell:'M1'},value:'125'}});
 h.state.error=new Error('offline');await h.api.refresh();assert.equal(h.api.get().outputs.get('L1')[0].span.textContent,'—');
 assert.equal(h.api.get().sheet.cells.M1.value,'125');assert.equal(h.nodes.get('save').disabled,true);
 h.state.error=null;await h.api.refresh();assert.equal(h.api.get().sheet.cells.M1.value,'125');assert.equal(h.nodes.get('save').disabled,false);
});
test('wholesalers, disabled admins and logout cannot retain private costs',async()=>{
 for(const change of [s=>s.role='wholesaler',s=>s.active=false,s=>s.session=null]){
  const h=await setup();change(h.state);await h.api.refresh();assert.equal(h.api.get().sheet,null);assert.equal(h.nodes.get('workspace').hidden,true);assert.equal(h.nodes.get('sections').children.length,0);
 }
});
test('logout while a read is in flight cannot reveal the sheet afterward',async()=>{
 const h=await setup();let release;h.state.gate=new Promise(r=>release=r);const pending=h.api.refresh();await new Promise(r=>setImmediate(r));
 h.callbacks.auth('SIGNED_OUT');release();await pending;assert.equal(h.api.get().sheet,null);assert.equal(h.nodes.get('workspace').hidden,true);
});
test('another admin update blocks saving a dirty draft until explicitly reloaded',async()=>{
 const h=await setup();h.nodes.get('workspace').input({target:{dataset:{cell:'M1'},value:'125'}});
 h.state.stored={...h.state.stored,updated_at:'v2',value:JSON.parse(JSON.stringify(h.state.stored.value))};h.state.stored.value.cells.M1.value='130';
 await h.api.refresh();assert.equal(h.api.get().sheet.cells.M1.value,'125');assert.equal(h.api.get().conflict,true);assert.equal(h.nodes.get('save').disabled,true);
 await h.api.refresh({discard:true});assert.equal(h.api.get().sheet.cells.M1.value,'130');assert.equal(h.api.get().dirty,false);assert.equal(h.api.get().conflict,false);
});
