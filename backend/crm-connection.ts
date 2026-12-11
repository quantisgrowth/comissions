import {tenantIntegrationDatabase} from './tenant-db.ts';

type Connection = {tenantId:string;companyId:string;secretHash:string;active:boolean};

// Configuration is supplied by the server's secret store. A connection belongs
// to exactly one company; the event body never determines its organization.
export async function resolveCrmConnection(rawDb:any, config:string|undefined, credential:string|null) {
  if(!config || !credential || credential.length<32 || credential.length>256) return null;
  let entries:Connection[];
  try { entries=JSON.parse(config); } catch { return null; }
  if(!Array.isArray(entries)||entries.length>1000) return null;
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(credential)))).map(b=>b.toString(16).padStart(2,'0')).join('');
  const matches=entries.filter(e=> e && typeof e.secretHash==='string' && e.secretHash===hash);
  if(matches.length!==1||matches[0].active!==true) return null;
  const {tenantId,companyId}=matches[0];
  if(typeof tenantId!=='string'||typeof companyId!=='string'||!/^[a-zA-Z0-9_-]{1,128}$/.test(companyId))return null;
  const scoped=tenantIntegrationDatabase(rawDb,tenantId,companyId);
  const {data:tenant,error:tenantError}=await rawDb.from('cm_tenants').select('id,active').eq('id',tenantId).maybeSingle();
  if(tenantError||tenant?.active!==true) return null;
  const {data:state,error:stateError}=await scoped.from('cm_state').select('data').eq('id',1).maybeSingle();
  if(stateError||!state?.data?.companies?.some((c:any)=>c.id===companyId)) return null;
  return {tenantId,companyId,db:scoped};
}
