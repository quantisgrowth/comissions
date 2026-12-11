const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const {stripTypeScriptTypes} = require('node:module');

const context = {Set};
vm.createContext(context);
vm.runInContext(stripTypeScriptTypes(fs.readFileSync('backend/tenant-db.ts','utf8')).replace(/export /g,''),context);
const {resolveTenantContext,tenantDatabase} = vm.runInContext('({resolveTenantContext,tenantDatabase})',context);
const A = '10000000-0000-4000-8000-000000000001';
const B = '10000000-0000-4000-8000-000000000002';
const PA = '20000000-0000-4000-8000-000000000001';
const PB = '20000000-0000-4000-8000-000000000002';
const tables = {
  cm_tenants:[{id:A,active:true},{id:B,active:true}],
  cm_tenant_states:[{tenant_id:A,id:1,version:3,data:{companies:[{id:'one'}]}},{tenant_id:B,id:1,version:3,data:{companies:[{id:'two'}]}}],
  cm_profiles:[{tenant_id:A,id:PA,active:true},{tenant_id:B,id:PB,active:true}],
  cm_audit:[],
};
const calls=[];
const rawDb={
  from(table){
    assert(table in tables);
    let mode='select',values,filters=[];
    const q={
      select(){return q;},update(v){mode='update';values=v;return q;},
      insert(v){mode='insert';values=v;return q;},upsert(v){mode='insert';values=v;return q;},
      delete(){mode='delete';return q;},eq(k,v){filters.push([k,v]);return q;},
      async maybeSingle(){const {data}=await q;return {data:data[0]??null,error:null};},
      async single(){return q.maybeSingle();},
      then(resolve,reject){
        calls.push({table,mode,filters:structuredClone(filters)});
        const selected=tables[table].filter(row=>filters.every(([k,v])=>row[k]===v));
        if(mode==='update')for(const row of selected)Object.assign(row,values);
        if(mode==='delete')tables[table]=tables[table].filter(row=>!selected.includes(row));
        if(mode==='insert')tables[table].push(...(Array.isArray(values)?values:[values]));
        return Promise.resolve({data:selected,error:null}).then(resolve,reject);
      },
    };
    return q;
  },
  rpc(name,args){calls.push({name,args});return Promise.resolve({data:null,error:null});},
};

(async()=>{
  const a=await resolveTenantContext(rawDb,{id:PA,tenant_id:A,active:true});
  const b=await resolveTenantContext(rawDb,{id:PB,tenant_id:B,active:true});
  assert.equal((await a.db.from('cm_state').select('*').eq('id',1).single()).data.data.companies[0].id,'one');
  assert.equal((await b.db.from('cm_state').select('*').eq('id',1).single()).data.data.companies[0].id,'two');
  await a.db.from('cm_state').update({version:4}).eq('id',1).eq('version',3);
  assert.equal(tables.cm_tenant_states[0].version,4);
  assert.equal(tables.cm_tenant_states[1].version,3);
  const people=await a.db.from('cm_profiles').select('*');
  assert.equal(people.data.length,1);
  assert.equal(people.data[0].id,PA);
  await a.db.from('cm_audit').insert({actor:PA,action:'fixture'});
  assert.equal(tables.cm_audit[0].tenant_id,A);
  assert.throws(()=>a.db.from('cm_tenants'),/fora do contexto/);
  assert.throws(()=>a.db.from('cm_profiles').insert({tenant_id:B,id:PB}),/não autorizada/);
  await a.db.rpc('cm_update_personal_profile',{person_id:PA,fields:{}});
  await a.db.rpc('cm_replace_team_products',{p_actor:PB,p_tenant:B,p_team:'team-a',p_product_ids:['one']});
  assert.equal(calls.at(-1).args.p_actor,PA);
  assert.equal(calls.at(-1).args.p_tenant,A);
  assert.throws(()=>a.db.rpc('cm_update_personal_profile',{person_id:PB,fields:{}}),/fora do contexto/);
  await assert.rejects(()=>resolveTenantContext(rawDb,{id:PA,active:true}),/não autorizada/);
  tables.cm_tenants[1].active=false;
  await assert.rejects(()=>resolveTenantContext(rawDb,{id:PB,tenant_id:B,active:true}),/não autorizada/);
  assert.throws(()=>tenantDatabase(rawDb,'',PA),/não autorizada/);
  console.log('Verified isolated tenant states, independent versions, scoped profiles, ownership on inserts, private RPC and inactive organization rejection using synthetic data.');
})().catch(e=>{console.error(e);process.exitCode=1;});
