// Server-only tenant boundary. Requires phase1-tenant-boundary.sql.
// This module must be installed at the authenticated request boundary before
// a multi-tenant API is published. Never accept tenantId from the client body.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const OWNED_TABLES = new Set([
  'cm_tenant_states','cm_profiles','cm_invites','cm_audit','cm_documents',
  'cm_job_titles','cm_personal_profiles','cm_teams','cm_team_members',
  'cm_team_products','cm_commission_rules','cm_leads','cm_demonstrations',
  'cm_reschedule_logs','cm_sales_commissions','cm_webhook_logs',
  'cm_proposal_catalog','cm_proposals','cm_demo_categories','cm_demo_settings',
]);

function requireId(value: unknown): string {
  if (typeof value !== 'string' || !UUID.test(value)) throw Error('Organização não autorizada.');
  return value.toLowerCase();
}

// The caller must supply the profile obtained from the verified Auth identity.
// No fallback to the legacy tenant: missing or inactive ownership fails closed.
export async function resolveTenantContext(rawDb: any, profile: any) {
  if (!profile || profile.active !== true) throw Error('Acesso não autorizado.');
  const tenantId = requireId(profile.tenant_id);
  const profileId = requireId(profile.id);
  const {data, error} = await rawDb.from('cm_tenants').select('id,active').eq('id',tenantId).maybeSingle();
  if (error || !data || data.id !== tenantId || data.active !== true) throw Error('Organização não autorizada.');
  return {tenantId, profileId, db: tenantDatabase(rawDb,tenantId,profileId)};
}

// Filter every owned query at its entry point, regardless of the calling
// module's own filters. A legacy cm_state request routes to the tenant row.
// Database constraints enforce immutable ownership and parent tenant matching.
function tenantTables(rawDb: any, tenantId: string, allowed: Set<string>) {
  function ownedValues(value: any, addOwner: boolean): any {
    if (Array.isArray(value)) return value.map(row => ownedValues(row,addOwner));
    if (!value || typeof value !== 'object') throw Error('Registro inválido.');
    if (Object.prototype.hasOwnProperty.call(value,'tenant_id') && value.tenant_id !== tenantId) {
      throw Error('Organização não autorizada.');
    }
    return addOwner ? {...value,tenant_id:tenantId} : {...value};
  }
  return {
    from(name: string) {
      const table = name === 'cm_state' ? 'cm_tenant_states' : name;
      if (!allowed.has(table)) throw Error('Tabela fora do contexto da organização.');
      const query = rawDb.from(table);
      return {
        select(...args: any[]) { return query.select(...args).eq('tenant_id',tenantId); },
        update(values: any, ...args: any[]) { return query.update(ownedValues(values,false),...args).eq('tenant_id',tenantId); },
        delete(...args: any[]) { return query.delete(...args).eq('tenant_id',tenantId); },
        insert(values: any, ...args: any[]) { return query.insert(ownedValues(values,true),...args); },
        upsert(values: any, ...args: any[]) { return query.upsert(ownedValues(values,true),...args); },
      };
    },
  };
}

// The CRM has no user identity and never receives storage or personal RPC access.
// Only invoke after resolving a trusted server-side connection.
export function tenantIntegrationDatabase(rawDb: any, authorizedTenant: string, authorizedCompany: string) {
  const tenantId=requireId(authorizedTenant);
  const tables=tenantTables(rawDb,tenantId,new Set([
    'cm_tenant_states','cm_profiles','cm_leads','cm_demonstrations',
    'cm_reschedule_logs','cm_sales_commissions','cm_webhook_logs',
    'cm_teams','cm_team_members','cm_team_products','cm_proposals'
  ]));
  return {
    from(name:string){const table=tables.from(name);if(name==='cm_proposals')return {select:(...args:any[])=>table.select(...args).eq('company',authorizedCompany)};if(name==='cm_teams')return {select:(...args:any[])=>table.select(...args).eq('company_id',authorizedCompany)};return ['cm_state','cm_tenant_states','cm_profiles','cm_team_members','cm_team_products'].includes(name)?{select:table.select}:table;},
    rpc(name:string,args:any){if(!['cm_crm_reschedule','cm_crm_close_sale'].includes(name))throw Error('Operação de integração não autorizada.');return rawDb.rpc(name,{...args,p_tenant:tenantId,p_company:authorizedCompany});}
  };
}

export function tenantDatabase(rawDb: any, authorizedTenant: string, authorizedProfile: string) {
  const tenantId = requireId(authorizedTenant);
  const profileId = requireId(authorizedProfile);
  // Legacy objects remain at their original paths. New objects use a tenant
  // prefix; documents are accessible only through metadata owned by the tenant.
  async function checkObject(bucket: string, path: string) {
    if (typeof path !== 'string' || !path || path.split('/').some(part=>!part||part==='.'||part==='..')) throw Error('Arquivo inválido.');
    if (bucket === 'profile-photos') {
      const prefix = [tenantId,profileId].join('/')+'/';
      const legacy = profileId+'/';
      const file = path.startsWith(prefix) ? path.slice(prefix.length) : path.startsWith(legacy) ? path.slice(legacy.length) : '';
      if (!/^[0-9a-f-]{36}\.(jpg|png)$/i.test(file)) throw Error('Foto não autorizada.');
      return;
    }
    const {data,error} = await rawDb.from('cm_documents').select('id').eq('tenant_id',tenantId).eq('object_path',path).maybeSingle();
    if(error||!data) throw Error('Documento não autorizado.');
  }
  function checkBucket(bucket: string) {
    if (!['profile-photos','sale-documents'].includes(bucket)) throw Error('Arquivos fora do contexto da organização.');
  }
  return {
    ...tenantTables(rawDb,tenantId,OWNED_TABLES),
    // The existing private settings RPC accepts only the authenticated profile.
    rpc(name: string, args: any) {
      if(name==='cm_replace_team_products')return rawDb.rpc(name,{p_actor:profileId,p_tenant:tenantId,p_team:args?.p_team,p_product_ids:args?.p_product_ids});
      if (name !== 'cm_update_personal_profile' || args?.person_id !== profileId) {
        throw Error('Operação fora do contexto da organização.');
      }
      return rawDb.rpc(name,args);
    },
    storage: {
      getBucket(bucket: string) { checkBucket(bucket); return rawDb.storage.getBucket(bucket); },
      from(bucket: string) {
        checkBucket(bucket);
        const storage = rawDb.storage.from(bucket);
        return {
          async createSignedUploadUrl(path: string, options: any) { await checkObject(bucket,path); return storage.createSignedUploadUrl(path,options); },
          async createSignedUrl(path: string, seconds: number, options?: any) { await checkObject(bucket,path); return storage.createSignedUrl(path,seconds,options); },
          async download(path: string) { await checkObject(bucket,path); return storage.download(path); },
          async remove(paths: string[]) { for(const path of paths) await checkObject(bucket,path); return storage.remove(paths); },
        };
      },
    },
  };
}
