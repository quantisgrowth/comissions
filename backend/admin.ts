// SuperAdmin Backoffice handler: manages tenants and SaaS provisioning.
// Restricted exclusively to platform superadmins (p.is_superadmin === true).

const TENANT_SUMMARY = 'id,slug,name,legal_name,document_cnpj,plan,active,created_at,updated_at,admin_settings';
const PAYMENT_STATES = ['unknown','current','pending','trial','overdue','cancelled'];
function adminSettings(value:any) {
  const v=value||{};
  if (!PAYMENT_STATES.includes(v.payment_status)) throw Error('Status financeiro inválido.');
  const number=(x:any,max:number)=>{if(x===null||x===''||x===undefined)return null;if(!['string','number'].includes(typeof x))throw Error('Valor administrativo inválido.');const n=Number(x);if(!Number.isFinite(n)||n<0||n>max)throw Error('Valor administrativo inválido.');return Math.round(n*100)/100;};
  const date=(x:any)=>{if(!x)return null;if(typeof x!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(x)||!Number.isFinite(Date.parse(x))||new Date(x).toISOString().slice(0,10)!==x)throw Error('Data inválida.');return x;};
  const string=(x:any,max:number)=>{if(x===undefined||x===null)return '';if(typeof x!=='string'||x.length>max)throw Error('Texto administrativo inválido.');return x.trim();};
  const limit=number(v.user_limit,100000);if(limit!==null&&!Number.isInteger(limit))throw Error('Limite de usuários inválido.');
  const email=string(v.contact_email,254);if(email&&!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))throw Error('E-mail de contato inválido.');
  return {payment_status:v.payment_status,monthly_amount:number(v.monthly_amount,10000000),discount_percent:number(v.discount_percent,100),billing_cycle:v.billing_cycle==='annual'?'annual':'monthly',contract_date:date(v.contract_date),next_due:date(v.next_due),user_limit:limit,contact_name:string(v.contact_name,150),contact_email:email,notes:string(v.notes,2000)};
}
function adminLogo(value:any) {
  if(value===null)return null;
  if(typeof value!=='string'||value.length>2796230||!/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(value))throw Error('Logo inválido: use PNG de até 2 MB.');
  const bytes=Uint8Array.from(atob(value.slice(22)),c=>c.charCodeAt(0));
  if(bytes.length>2*1024*1024||bytes.length<24||![137,80,78,71,13,10,26,10].every((b,i)=>bytes[i]===b))throw Error('Logo PNG inválido.');
  const header=new DataView(bytes.buffer),w=header.getUint32(16),h=header.getUint32(20);
  if(!((w===512&&h===512)||(w===600&&h===240)))throw Error('Dimensões de logo inválidas.');
  return value;
}

export async function handleAdmin(db: any, p: any, input: any, issueInvite: any, recoveryUrl?:string) {
  const isSuper = p.is_superadmin === true && p.active === true && p.role==='Administrador';
  if (!isSuper) throw Error('Acesso restrito à administração da plataforma (SuperAdmin).');

  if (input.action === 'admin-check') {
    return {
      superadmin: true,
      profile: { id: p.id, name: p.name, email: p.email }
    };
  }

  if (input.action === 'admin-tenants-list') {
    const { data: tenants, error } = await db
      .from('cm_tenants')
      .select(TENANT_SUMMARY)
      .order('created_at', { ascending: false });
    if (error) {
      if (['42P01', 'PGRST205'].includes(error.code)) {
        return { ready: false, message: 'Execute o script saas-tenants-teams.sql no Supabase.', tenants: [] };
      }
      throw error;
    }

    // Retrieve stats per tenant (counts of profiles)
    const { data: profileCounts,error:profilesError } = await db
      .from('cm_profiles')
      .select('tenant_id, id, active');
    if(profilesError)throw profilesError;

    const counts: Record<string, { total: number; active: number }> = {};
    for (const row of profileCounts || []) {
      const tid = row.tenant_id;
      if (!tid) continue;
      counts[tid] = counts[tid] || { total: 0, active: 0 };
      counts[tid].total++;
      if (row.active) counts[tid].active++;
    }

    const list = (tenants || []).map((t: any) => ({
      ...t,
      usersCount: counts[t.id]?.total || 0,
      activeUsersCount: counts[t.id]?.active || 0
    }));

    return { ready: true, tenants: list };
  }

  if(input.action==='admin-tenant-detail') {
    const {data:tenant,error}=await db.from('cm_tenants').select(TENANT_SUMMARY+',admin_logo').eq('id',input.tenantId).maybeSingle();
    if(error||!tenant)throw Error('Empresa não encontrada.');
    const {data:profiles,error:profileError}=await db.from('cm_profiles').select('id,name,email,auth_id,active,role,is_superadmin').eq('tenant_id',tenant.id).eq('role','Administrador').eq('is_superadmin',false);
    if(profileError)throw profileError;
    const administrators=await Promise.all((profiles||[]).map(async (row:any)=>{
      const auth=row.auth_id?await db.auth.admin.getUserById(row.auth_id):null;
      const user=auth?.data?.user;
      return {id:row.id,name:row.name,email:user?.email||row.email,active:row.active,activated:!!row.auth_id,canReset:!!(row.active&&user?.email),lastAccess:user?.last_sign_in_at||null};
    }));
    const {data:audit,error:auditError}=await db.from('cm_audit').select('action,created_at,admin_details').eq('target_tenant_id',tenant.id).order('created_at',{ascending:false}).limit(30);
    if(auditError)throw auditError;
    return {tenant,administrators,audit:audit||[]};
  }
  if(input.action==='admin-owner-recovery') {
    const {data:target,error}=await db.from('cm_profiles').select('id,auth_id,tenant_id,active,role,is_superadmin').eq('id',input.profileId).eq('tenant_id',input.tenantId).maybeSingle();
    if(error||!target||!target.active||target.role!=='Administrador'||target.is_superadmin||!target.auth_id)throw Error('Administrador indisponível para recuperação.');
    const {data:tenant,error:tenantError}=await db.from('cm_tenants').select('id,active').eq('id',target.tenant_id).maybeSingle();
    if(tenantError||!tenant?.active)throw Error('Empresa indisponível.');
    const {data:auth,error:authError}=await db.auth.admin.getUserById(target.auth_id);
    recoveryUrl ||= (globalThis as any).Deno?.env?.get('COMISSIONS_SITE_URL') || ((globalThis as any).Deno?.env?.get('SUPABASE_URL')==='https://xcrmszvoqhqgbbdfsbqv.supabase.co'?'http://127.0.0.1:8000/':'');
    if(authError||!auth?.user?.email||!recoveryUrl)throw Error('Recuperação indisponível.');
    const redirect=new URL(recoveryUrl);if(redirect.protocol!=='https:'&&!(redirect.protocol==='http:'&&['127.0.0.1','localhost'].includes(redirect.hostname)))throw Error('Endereço de recuperação inválido.');
    const {error:auditError}=await db.from('cm_audit').insert({tenant_id:p.tenant_id,actor:p.id,action:'admin-owner-recovery-request',target_type:'profile',target_id:target.id,target_tenant_id:target.tenant_id});
    if(auditError)throw Error('Não foi possível registrar a solicitação.');
    const {error:sendError}=await db.auth.resetPasswordForEmail(auth.user.email,{redirectTo:redirect.toString()});
    if(sendError)throw Error('Não foi possível solicitar recuperação agora.');
    return {requested:true};
  }

  if (input.action === 'admin-tenant-save') {
    const v = input.tenant || {};
    const name = String(v.name || '').trim();
    const slug = String(v.slug || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '-');
    if (name.length < 2 || name.length > 150) throw Error('Informe o nome da empresa (2 a 150 caracteres).');
    if (!/^[a-z0-9][a-z0-9_-]{1,63}$/.test(slug)) throw Error('Slug inválido: use de 2 a 64 letras minúsculas, números e hífens.');

    const fields:any = {
      name,
      slug,
      legal_name: v.legal_name ? String(v.legal_name).trim() : null,
      document_cnpj: v.document_cnpj ? String(v.document_cnpj).replace(/\D/g, '') : null,
      plan: ['standard', 'pro', 'enterprise'].includes(v.plan) ? v.plan : 'standard',
      active: v.active !== false,
      updated_at: new Date().toISOString()
    };
    if(Object.prototype.hasOwnProperty.call(v,'admin_settings'))fields.admin_settings=adminSettings(v.admin_settings);
    if(Object.prototype.hasOwnProperty.call(v,'admin_logo'))fields.admin_logo=adminLogo(v.admin_logo);

    let saved: any;
    if (v.id) {
      if(!fields.active){
        const {data:platformProfiles,error:platformError}=await db.from('cm_profiles').select('id').eq('tenant_id',v.id).eq('is_superadmin',true);
        if(platformError)throw platformError;
        if(v.id===p.tenant_id||platformProfiles?.length)throw Error('A organização de administração da plataforma deve permanecer ativa.');
      }
      const { data, error } = await db.from('cm_tenants').update(fields).eq('id', v.id).select().single();
      if (error) {if(error.code==='23505')throw Error('Já existe uma empresa com este identificador (slug).');throw error;}
      saved = data;
    } else {
      const { data, error } = await db.from('cm_tenants').insert(fields).select().single();
      if (error) {
        if (error.code === '23505') throw Error('Já existe uma empresa com este identificador (slug).');
        throw error;
      }
      saved = data;
    }

    const {error:auditError}=await db.from('cm_audit').insert({ tenant_id:p.tenant_id, actor: p.id, action: 'admin-tenant-save',target_type:'tenant',target_id:saved.id,target_tenant_id:saved.id,admin_details:{slug,plan:fields.plan,active:fields.active,payment_status:fields.admin_settings?.payment_status||null,logo_changed:Object.prototype.hasOwnProperty.call(fields,'admin_logo')} });
    if(auditError)throw Error('Organização salva, mas não foi possível registrar a auditoria.');
    return { saved: true, tenant: saved };
  }

  if (input.action === 'admin-tenant-owner-invite') {
    const tenantId = input.tenantId;
    if (!tenantId) throw Error('Identificador da empresa não informado.');
    const { data: tenant, error: tenantErr } = await db.from('cm_tenants').select('*').eq('id', tenantId).maybeSingle();
    if (tenantErr || !tenant || tenant.active !== true) throw Error('Empresa cliente não encontrada ou inativa.');

    const email = String(input.email || '').trim().toLowerCase();
    const name = String(input.name || '').trim();
    if (!name || name.length < 2) throw Error('Informe o nome do administrador da empresa.');
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw Error('E-mail do administrador inválido.');

    const moduleNames = ['Visão geral', 'Empresas', 'Demonstrações', 'Contratos', 'Recebíveis', 'Comissões', 'Produtos e regras', 'Metas', 'Automações', 'Propostas', 'Usuários e acessos'];
    const fields = {
      name,
      email,
      role: 'Administrador',
      tenant_id: tenant.id,
      all_companies: true,
      companies: [],
      active: true,
      modules: moduleNames
    };

    const { data: existing, error: existingError } = await db.from('cm_profiles').select('*').eq('email', email).maybeSingle();
    if(existingError) throw existingError;
    if(existing && existing.tenant_id !== tenant.id) throw Error('Este e-mail já possui um cadastro no sistema.');
    if(existing && (existing.is_superadmin || existing.role!=='Administrador'))throw Error('Este perfil já possui outra função. Gerencie o acesso na organização.');
    let target: any;
    if (existing?.auth_id) throw Error('Este e-mail já possui um usuário ativo no sistema.');
    if (existing) {
      const { data, error } = await db.from('cm_profiles').update(fields).eq('id', existing.id).eq('is_superadmin',false).select().single();
      if (error) throw error;
      target = data;
    } else {
      const { data, error } = await db.from('cm_profiles').insert(fields).select().single();
      if (error) throw error;
      target = data;
    }

    return await issueInvite(target,p.id);
  }

  throw Error('Ação administrativa inválida.');
}

