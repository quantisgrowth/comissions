const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const {stripTypeScriptTypes}=require('node:module');

// Exercise both actual authenticated entrypoints against a synthetic data store.
const tenantA='10000000-0000-4000-8000-000000000001';
const tenantB='10000000-0000-4000-8000-000000000002';
const profileA='20000000-0000-4000-8000-000000000001';
const profileB='20000000-0000-4000-8000-000000000002';
const state=name=>({companies:[{id:'one',name}],products:[],contracts:[],invoices:[],goals:[],extraCommissions:[]});
const profile=(id,auth,tenant_id,name)=>({id,auth_id:auth,tenant_id,name,role:'Administrador',active:true,all_companies:true,companies:[]});
const tables={
  cm_tenants:[{id:tenantA,active:true},{id:tenantB,active:true}],
  cm_profiles:[profile(profileA,'a',tenantA,'Equipe A'),profile(profileB,'b',tenantB,'Equipe B')],
  cm_tenant_states:[{tenant_id:tenantA,id:1,version:7,data:state('Empresa A')},{tenant_id:tenantB,id:1,version:11,data:state('Empresa B')}],
  cm_proposal_catalog:[],
  cm_proposals:[{tenant_id:tenantA,company:'one',created_by:profileA,id:'proposal-a'},{tenant_id:tenantB,company:'one',created_by:profileB,id:'proposal-b'}]
};
const rawDb={
  storage:{from(bucket){assert.equal(bucket,'sale-documents');return {};}},
  auth:{async getUser(token){return {data:{user:{id:token}},error:null};}},
  from(table){
    assert(table in tables,`Unexpected table ${table}`);
    const filters=[];
    const q={select(){return q;},eq(key,value){filters.push(r=>r[key]===value);return q;},order(){return q;},limit(){return q;},
      async single(){return {data:structuredClone(tables[table].filter(r=>filters.every(f=>f(r)))[0]),error:null};},
      async maybeSingle(){return q.single();},
      then(resolve,reject){return Promise.resolve({data:structuredClone(tables[table].filter(r=>filters.every(f=>f(r)))),error:null}).then(resolve,reject);}
    };return q;
  }
};
let handler;
const ctx={rawDb,Response,Request,structuredClone,Date,TextEncoder,crypto:require('node:crypto').webcrypto,Deno:{env:{get:()=> 'https://example.test/'},serve(fn){handler=fn;}}};
vm.createContext(ctx);
const load=file=>vm.runInContext(stripTypeScriptTypes(fs.readFileSync(file,'utf8')).replace(/^import .*;\n/gm,'').replace(/export /g,''),ctx);
load('backend/tenant-db.ts');load('backend/domain.ts');load('backend/proposals.ts');
const source=fs.readFileSync('backend/index.ts','utf8');
vm.runInContext(stripTypeScriptTypes(source.slice(source.indexOf('const site='))),ctx);
const api=handler;
const proposals=fs.readFileSync('backend/proposals-entry.ts','utf8');
vm.runInContext(stripTypeScriptTypes(proposals.slice(proposals.indexOf('Deno.serve('))),ctx);
const proposalApi=handler;
async function call(fn,token,input){const response=await fn(new Request('https://example.test',{method:'POST',headers:{Authorization:'Bearer '+token},body:JSON.stringify(input)}));const result=await response.json();assert.equal(response.status,200,result.error);return result;}
(async()=>{
  for(const [token,name,version,id] of [['a','Empresa A',7,'proposal-a'],['b','Empresa B',11,'proposal-b']]){
    const result=await call(api,token,{action:'load'});
    assert.equal(result.state.companies[0].name,name);
    assert.equal(result.state.users.length,1);
    assert.equal(result.version,version);
    const proposals=await call(proposalApi,token,{action:'list',company:'one'});
    assert.deepEqual(proposals.proposals.map(p=>p.id),[id]);
  }
  console.log('Verified two authenticated organizations load independent state versions and proposal catalogs through the actual entrypoints.');
})().catch(e=>{console.error(e);process.exitCode=1;});
