const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {stripTypeScriptTypes}=require('node:module'),crypto=require('node:crypto');
const tenants=['10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002'];
const credentials=tenants.map(()=>crypto.randomBytes(32).toString('hex'));
const config=JSON.stringify(tenants.map((tenantId,i)=>({tenantId,companyId:'quantis',active:true,secretHash:crypto.createHash('sha256').update(credentials[i]).digest('hex')})));
const tables={cm_tenants:tenants.map(id=>({id,active:true})),cm_tenant_states:tenants.map(tenant_id=>({id:1,tenant_id,data:{companies:[{id:'quantis'}]}})),cm_profiles:[],cm_leads:[],cm_demonstrations:[],cm_webhook_logs:[]};
const rawDb={from(table){assert(table in tables);let insert,filters=[];const results=()=>{
  if(insert){const row={id:crypto.randomUUID(),...insert};tables[table].push(row);insert=null;return [row];}
  return tables[table].filter(r=>filters.every(f=>f(r)));
};const q={select(){return q;},eq(k,v){filters.push(r=>r[k]===v);return q;},insert(v){insert=v;return q;},async single(){return {data:results()[0],error:null};},async maybeSingle(){return {data:results()[0]||null,error:null};},then(resolve,reject){return Promise.resolve({data:results(),error:null}).then(resolve,reject);}};return q;}};
let handler;const ctx={rawDb,crypto:crypto.webcrypto,Request,Response,TextEncoder,TextDecoder,console,Deno:{env:{get:()=>config},serve(fn){handler=fn;}}};vm.createContext(ctx);
for(const file of ['backend/tenant-db.ts','backend/crm-connection.ts','backend/demonstrations.ts'])vm.runInContext(stripTypeScriptTypes(fs.readFileSync(file,'utf8')).replace(/^import .*;\n/gm,'').replace(/export /g,''),ctx);
const entry=fs.readFileSync('backend/crm-webhook-entry.ts','utf8');vm.runInContext(stripTypeScriptTypes(entry.slice(entry.indexOf('Deno.serve('))),ctx);
(async()=>{
  // Two normal incoming CRM events: same local company/deal keys, different configured organizations.
  for(let i=0;i<tenants.length;i++){
    const payload={event:'demo_scheduled',company_id:'quantis',data:{deal_id:'fixture-deal',company_name:'Empresa fictícia '+i,email:'contact@example.test',scheduled_at:'2026-11-23T14:00:00Z'}};
    const response=await handler(new Request('https://example.test/webhook',{method:'POST',headers:{'x-webhook-secret':credentials[i]},body:JSON.stringify(payload)}));
    assert.equal(response.status,200);assert.equal((await response.json()).action,'created');
  }
  assert.equal(tables.cm_demonstrations.length,2);assert.deepEqual(tables.cm_demonstrations.map(d=>d.tenant_id),tenants);
  assert.equal(tables.cm_leads.length,2);assert.deepEqual(tables.cm_leads.map(d=>d.tenant_id),tenants);
  assert.equal(tables.cm_webhook_logs.length,2);assert(tables.cm_webhook_logs.every(l=>!JSON.stringify(l.payload).includes('contact@example.test')));
  console.log('Verified dedicated CRM endpoint, separate server-configured organizations and minimized event history with fictional data.');
})().catch(e=>{console.error(e);process.exitCode=1;});
