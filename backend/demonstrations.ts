// Demonstrations & CRM Webhook Controller
// Manages commercial demos, reschedule logs, and sales commissions from CRM DataCrazy.

const demoStatuses = ['agendado','aguardando_reagendamento','demo_follow_up','trial','realizado','fechado','perdido'];
const demoTerminal = (status:any) => ['fechado','perdido'].includes(status);
const sameDemoDate = (a:any,b:any) => a==null&&b==null || !!a&&!!b&&Date.parse(a)===Date.parse(b);
const leadLimits: Record<string,number> = {company_name:200,contact_name:200,phone:80,email:254,segment:200,contact_role:120,cnpj:40};
const demoCategoryDefaults:Record<string,string[]>={segment:['Locação','Terraplanagem','Construção civil','Transporte e logística','Munck e guindastes','Indústria','Comércio','Serviços','Outro'],role:['Proprietário','Sócio','Diretor','Gerente','Coordenador','Supervisor','Analista','Comprador','Operacional','Outro']};
const demoCategoryName=(name:string)=>name.normalize('NFKC').trim().replace(/\s+/g,' ').toLocaleLowerCase('pt-BR');
Object.assign(demoCategoryDefaults,{origin:['Prospecção ativa','Indicação','Inbound','Evento','CRM','Outro'],meeting_type:['Demonstração','Diagnóstico','Retorno','Apresentação de proposta','Outro'],channel:['Google Meet','Microsoft Teams','Zoom','Telefone','Presencial','Outro'],loss:['Sem budget / Preço alto','Optou por concorrente','Não tem fit com o produto','Projeto adiado / Timing incorreto','No-show recorrente / Sem contato','Outro'],reschedule:['Solicitação do cliente','Conflito de agenda','Indisponibilidade do responsável','Outro'],no_show:['Não respondeu','Esqueceu a reunião','Problema técnico','Outro']});
const demoRuleDefaults={days:[1,2,3,4,5],start:'08:00',end:'18:00',duration:30,buffer:0,minAdvance:0,maxAdvance:0,noShowGrace:0,dailyLimit:0,blockConflicts:false,allowOutside:true,requireRescheduleReason:true,requireLossReason:true,requireNoShowReason:false,requirePhone:false,requireSegment:false};
function demoRules(input:any){
  const result:any={...demoRuleDefaults};
  for(const key of ['blockConflicts','allowOutside','requireRescheduleReason','requireLossReason','requireNoShowReason','requirePhone','requireSegment']){if(typeof input?.[key]!=='boolean')throw Error('Regra inválida.');result[key]=input[key];}
  for(const [key,min,max] of [['duration',5,480],['buffer',0,180],['minAdvance',0,1440],['maxAdvance',0,365],['noShowGrace',0,120],['dailyLimit',0,100]] as any){const v=input?.[key];if(!Number.isInteger(v)||v<min||v>max)throw Error('Limite de agendamento inválido.');result[key]=v;}
  for(const key of ['start','end']){if(typeof input?.[key]!=='string'||!/^([01]\d|2[0-3]):[0-5]\d$/.test(input[key]))throw Error('Horário comercial inválido.');result[key]=input[key];}
  if(result.start>=result.end)throw Error('O horário final deve ser posterior ao inicial.');
  if(!Array.isArray(input?.days)||!input.days.length||input.days.some((v:any)=>!Number.isInteger(v)||v<0||v>6))throw Error('Informe os dias de atendimento.');
  result.days=[...new Set(input.days)];return result;
}
async function readDemoRules(db:any,cid:string){const {data,error}=await db.from('cm_demo_settings').select('*').eq('company_id',cid).maybeSingle();if(error)throw Error('Configurações de agendamento indisponíveis.');return {...demoRuleDefaults,...(data?.rules||{}),configured:!!data};}
function effectiveDemoDefaults(rows:any[]){return Object.fromEntries(Object.entries(demoCategoryDefaults).map(([kind,names])=>[kind,names.filter(name=>!rows.some(r=>r.kind===kind&&(r.source_default===name||r.normalized===demoCategoryName(name))))]));}
function demoCategoryAllowed(rows:any[],kind:string,value:any){return !value||effectiveDemoDefaults(rows)[kind]?.includes(value)||rows.some(r=>r.kind===kind&&r.name===value&&r.active!==false);}
function demoLocalTime(iso:string){const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(iso));const p=Object.fromEntries(parts.map(v=>[v.type,v.value]));return {day:p.year+'-'+p.month+'-'+p.day,time:p.hour+':'+p.minute,weekday:new Date(p.year+'-'+p.month+'-'+p.day+'T12:00:00Z').getUTCDay()};}
async function validateDemoSlot(db:any,cid:string,scheduled:string,selection:any,details:any,rules:any,excludeId:any,checkWindow:boolean){
  const start=Date.parse(scheduled),duration=details?.duration||rules.duration,end=start+duration*60000,now=Date.now();
  if(checkWindow){if(rules.minAdvance&&start<now+rules.minAdvance*60000)throw Error('A reunião não respeita a antecedência mínima.');if(rules.maxAdvance&&start>now+rules.maxAdvance*86400000)throw Error('A reunião excede a antecedência máxima.');if(!rules.allowOutside){const a=demoLocalTime(scheduled),b=demoLocalTime(new Date(end).toISOString());if(!rules.days.includes(a.weekday)||a.day!==b.day||a.time<rules.start||b.time>rules.end)throw Error('Agendamento fora do expediente configurado.');}}
  if(!rules.blockConflicts&&!rules.dailyLimit)return;
  const ids=[selection.sdr_id,selection.closer_id].filter(Boolean);if(!ids.length)return;
  const {data,error}=await db.from('cm_demonstrations').select('*').eq('company_id',cid).is('archived_at',null);if(error)throw Error('Não foi possível conferir a disponibilidade.');
  const rows=(data||[]).filter((r:any)=>r.id!==excludeId&&!['perdido','fechado','aguardando_reagendamento'].includes(r.status)&&r.current_scheduled_date);
  for(const id of new Set(ids)){const matches=rows.filter((r:any)=>[r.sdr_id,r.closer_id].includes(id));if(rules.dailyLimit&&matches.filter((r:any)=>demoLocalTime(r.current_scheduled_date).day===demoLocalTime(scheduled).day).length>=rules.dailyLimit)throw Error('Limite diário do responsável atingido.');if(rules.blockConflicts&&matches.some((r:any)=>{if(r.is_completed)return false;const s=Date.parse(r.current_scheduled_date),e=s+(r.schedule_details?.duration||rules.duration)*60000,buffer=rules.buffer*60000;return start<e+buffer&&end+buffer>s;}))throw Error('Conflito de horário com outro agendamento do responsável.');}
}
function demoText(value:any, max:number, label:string) {
  if (value == null) return null;
  if (typeof value !== 'string' || value.trim().length > max) throw Error(label+' inválido.');
  return value.trim() || null;
}
function demoLeadFields(input:any) {
  const fields:Record<string,any> = {};
  for (const [key,max] of Object.entries(leadLimits)) {
    if (!Object.prototype.hasOwnProperty.call(input,key)) continue;
    const value=demoText(input[key],max,'Dado do lead');
    if (key==='email' && value && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) throw Error('E-mail do lead inválido.');
    fields[key]=key==='email' && value ? value.toLowerCase() : value;
  }
  return fields;
}
function demoMoney(value:any) {
  if (typeof value !== 'number' && (typeof value !== 'string' || !/^\d+(?:\.\d{1,2})?$/.test(value.trim()))) throw Error('Valor financeiro inválido.');
  const amount=Number(value);
  if (!Number.isFinite(amount)||amount<0||amount>9999999999.99||Math.abs(amount*100-Math.round(amount*100))>0.0002) throw Error('Valor financeiro inválido.');
  return Math.round(amount*100)/100;
}
function demoDate(value:any) {
  if (value==null||value==='') return null;
  if (typeof value!=='string'||!Number.isFinite(Date.parse(value))) throw Error('Data da reunião inválida.');
  return value.trim();
}

// Validate changed assignments against the central catalog and active commercial
// memberships. Legacy assignments stay intact until explicitly changed.
async function demoCommercialSelection(db:any,companyId:string,selection:any) {
  const {data:state,error}=await db.from('cm_state').select('data').eq('id',1).single();
  if(error||!state?.data) throw Error('Não foi possível conferir o catálogo comercial.');
  if(!state.data.companies?.some((v:any)=>v.id===companyId))throw Error('Empresa não disponível no catálogo.');
  const productId=selection.product_id;
  if(productId!=null&&!state.data.products?.some((v:any)=>v.id===productId&&v.company===companyId&&!v.archived)) throw Error('Produto não disponível nesta empresa.');
  const participants=[['sdr',selection.sdr_id],['closer',selection.closer_id]].filter(([,id])=>id!=null);
  if(!participants.length)return [];
  const ids=[...new Set(participants.map(([,id])=>id))];
  const profiles=await db.from('cm_profiles').select('id,active,all_companies,companies').in('id',ids);
  if(profiles.error) throw Error('Não foi possível conferir os responsáveis.');
  for(const id of ids)if(!profiles.data?.some((v:any)=>v.id===id&&v.active&&(v.all_companies||v.companies?.includes(companyId))))throw Error('Responsável não disponível nesta empresa.');
  const teams=await db.from('cm_teams').select('id,company_id,active').eq('company_id',companyId).eq('active',true);
  if(teams.error)throw Error('Não foi possível conferir os times comerciais.');
  const teamIds=(teams.data||[]).map((t:any)=>t.id);
  if(!teamIds.length)return [];
  const [members,links]=await Promise.all([db.from('cm_team_members').select('team_id,profile_id,commercial_role,active').in('team_id',teamIds).in('profile_id',ids).eq('active',true),db.from('cm_team_products').select('team_id,product_id').in('team_id',teamIds)]);
  if(members.error||links.error)throw Error('Não foi possível conferir os vínculos comerciais.');
  const selected=new Set<string>();
  for(const [role,id] of participants){
    const memberships=(members.data||[]).filter((m:any)=>m.profile_id===id);
    if(!memberships.length)continue; // legacy/default commercial policy
    const matching=memberships.filter((m:any)=>m.commercial_role===role);
    if(!matching.length)throw Error('O responsável não possui o papel comercial selecionado nesta empresa.');
    const permitted=matching.filter((m:any)=>{const authorized=(links.data||[]).filter((l:any)=>l.team_id===m.team_id);return productId==null||!authorized.length||authorized.some((l:any)=>l.product_id===productId);});
    if(!permitted.length)throw Error('Produto não autorizado para o time do responsável.');
    permitted.forEach((m:any)=>selected.add(m.team_id));
  }
  return [...selected];
}

export async function handleDemonstrations(db: any, p: any, input: any) {
  const tenantId = p.tenant_id || '00000000-0000-0000-0000-000000000001';
  const isManager = ['Administrador', 'Gestor'].includes(p.role);
  const canOperate = (demo: any) => !!demo && !demo.archived_at && (p.all_companies || (p.companies||[]).includes(demo.company_id)) && (isManager || demo.sdr_id===p.id || demo.closer_id===p.id);

  if (input.action !== 'webhook-logs-list' && p.role !== 'Administrador' && !p.modules?.includes('Demonstrações') && p.modules != null) throw Error('Sem acesso a Demonstrações.');

  if(['demo-categories-list','demo-category-save','demo-category-update','demo-config-init','demo-rules-save'].includes(input.action)){
    const companyId=String(input.companyId||'');
    const {data:state,error}=await db.from('cm_state').select('data').eq('id',1).single();
    if(error||!state?.data?.companies?.some((c:any)=>c.id===companyId)||(!p.all_companies&&!(p.companies||[]).includes(companyId)))throw Error('Empresa não autorizada.');
    const {data:rows,error:readError}=await db.from('cm_demo_categories').select('*').eq('company_id',companyId);
    if(readError)throw Error('Não foi possível consultar os cadastros.');
    if(input.action==='demo-categories-list')return {categories:rows||[],defaults:effectiveDemoDefaults(rows||[]),rules:await readDemoRules(db,companyId)};
    if(!isManager)throw Error('Somente gestores podem cadastrar categorias.');
    if(input.action==='demo-rules-save'){
      const rules=demoRules(input.rules);
      const existing=await db.from('cm_demo_settings').select('*').eq('company_id',companyId).maybeSingle();if(existing.error)throw existing.error;
      const result=existing.data?await db.from('cm_demo_settings').update({rules}).eq('id',existing.data.id).eq('company_id',companyId).select().single():await db.from('cm_demo_settings').insert({tenant_id:tenantId,company_id:companyId,rules}).select().single();
      if(result.error)throw result.error;await db.from('cm_audit').insert({actor:p.id,action:'demo-rules-save'});return {rules};
    }
    if(input.action==='demo-config-init'){
      const missing=effectiveDemoDefaults(rows||[]);
      const entries=Object.entries(missing).flatMap(([kind,names])=>names.map((name,index)=>({tenant_id:tenantId,company_id:companyId,kind,name,normalized:demoCategoryName(name),source_default:name,active:true,sort_order:index})));
      if(entries.length){const inserted=await db.from('cm_demo_categories').insert(entries);if(inserted.error)throw inserted.error;}
      const list=await db.from('cm_demo_categories').select('*').eq('company_id',companyId);if(list.error)throw list.error;
      const [leads,demos,logs]=await Promise.all([db.from('cm_leads').select('*').eq('company_id',companyId),db.from('cm_demonstrations').select('*').eq('company_id',companyId),db.from('cm_reschedule_logs').select('*')]);
      if(leads.error||demos.error||logs.error)throw Error('Não foi possível conferir vínculos.');
      const ids=new Set((demos.data||[]).map((d:any)=>d.id));
      const categories=(list.data||[]).map((r:any)=>{const names=[r.name,...(r.previous_names||[])],matches=(v:any)=>names.includes(v);const field=r.kind==='role'?'contact_role':'segment';let usage=r.kind==='role'||r.kind==='segment'?(leads.data||[]).filter((l:any)=>matches(l[field])).length:r.kind==='reschedule'?(logs.data||[]).filter((l:any)=>ids.has(l.demonstration_id)&&matches(l.reason_category)).length:(demos.data||[]).filter((d:any)=>matches(d.schedule_details?.[r.kind])||matches(d.schedule_details?.[r.kind+'_reason'])).length;return {...r,usage};});
      return {categories,defaults:{},rules:await readDemoRules(db,companyId)};
    }
    const kind=input.kind,name=demoText(input.name,120,'Nome da categoria');
    if(!Object.prototype.hasOwnProperty.call(demoCategoryDefaults,kind)||!name)throw Error('Informe a categoria.');
    const normalized=demoCategoryName(name);
    const existing=input.action==='demo-category-update'?(rows||[]).find((r:any)=>r.id===input.id&&r.kind===kind):null;
    if(input.action==='demo-category-update'&&!existing)throw Error('Categoria indisponível.');
    if(effectiveDemoDefaults(rows||[])[kind].some(v=>demoCategoryName(v)===normalized)||(rows||[]).some((r:any)=>r.id!==existing?.id&&r.kind===kind&&(r.normalized===normalized||(r.previous_names||[]).some((v:string)=>demoCategoryName(v)===normalized))))throw Error('Categoria já cadastrada ou utilizada no histórico.');
    if(existing){if(typeof input.active!=='boolean'||!Number.isInteger(input.sortOrder)||input.sortOrder<0||input.sortOrder>9999)throw Error('Configuração inválida.');const previous_names=[...new Set([...(existing.previous_names||[]),...(existing.name!==name?[existing.name]:[])])].slice(-100);const result=await db.from('cm_demo_categories').update({name,normalized,active:input.active,sort_order:input.sortOrder,previous_names}).eq('id',existing.id).eq('company_id',companyId).select().single();if(result.error)throw result.error;await db.from('cm_audit').insert({actor:p.id,action:'demo-category-update'});return {category:result.data};}
    if((rows||[]).length>=400)throw Error('Limite de categorias atingido.');
    const {data:category,error:writeError}=await db.from('cm_demo_categories').insert({tenant_id:tenantId,company_id:companyId,kind,name,normalized,active:true,sort_order:999}).select().single();
    if(writeError||!category)throw Error('Não foi possível cadastrar a categoria.');
    await db.from('cm_audit').insert({actor:p.id,action:'demo-category-save'});
    return {category};
  }
  if (input.action === 'demo-archive') {
    if (!isManager) throw Error('Somente administradores e gestores podem excluir agendamentos.');
    let query = db.from('cm_demonstrations').update({ archived_at: new Date().toISOString() })
      .eq('tenant_id', tenantId).eq('id', input.demoId).is('archived_at', null)
      .in('status', ['agendado', 'aguardando_reagendamento']).eq('is_completed', false);
    if (!p.all_companies) query = query.in('company_id', p.companies);
    const {data, error} = await query.select('id').maybeSingle();
    if (error) throw error;
    if (!data) throw Error('Agendamento indisponível para exclusão.');
    await db.from('cm_audit').insert({actor:p.id, action:'demo-archive'});
    return {archived:true};
  }

  // 1. Listagem de demonstrações para o usuário autenticado
  if (input.action === 'demos-list') {
    let query = db.from('cm_demonstrations').select('*').eq('tenant_id', tenantId).is('archived_at', null);

    if (input.companyId && input.companyId !== 'all') {
      if (!p.all_companies && !p.companies.includes(input.companyId)) throw Error('Empresa não autorizada.');
      query = query.eq('company_id', input.companyId);
    } else if (!p.all_companies) {
      query = query.in('company_id', p.companies);
    }

    // Vendedores consultam demos onde são Closer ou SDR, a menos que sejam gestores
    if (!isManager) {
      query = query.or(`sdr_id.eq.${p.id},closer_id.eq.${p.id}`);
    }

    const { data: demos, error: demoErr } = await query.order('current_scheduled_date', { ascending: false });
    if (demoErr) throw demoErr;

    const demoIds = (demos || []).map((d: any) => d.id);
    const leadIds = [...new Set((demos || []).map((d: any) => d.lead_id).filter(Boolean))];

    const [leadsRes, reschedulesRes, commissionsRes] = await Promise.all([
      leadIds.length ? db.from('cm_leads').select('*').in('id', leadIds) : Promise.resolve({ data: [] }),
      demoIds.length ? db.from('cm_reschedule_logs').select('*').in('demonstration_id', demoIds).order('created_at', { ascending: false }) : Promise.resolve({ data: [] }),
      demoIds.length ? db.from('cm_sales_commissions').select('*').in('demonstration_id', demoIds) : Promise.resolve({ data: [] })
    ]);

    return {
      demos: demos || [],
      leads: leadsRes.data || [],
      reschedules: reschedulesRes.data || [],
      commissions: commissionsRes.data || []
    };
  }

  // 2. Criação ou edição manual de demonstração
  if (input.action === 'demo-save') {
    const d = {...(input.demo || {})};
    const scheduleOnly=input.scheduleOnly===true;
    if(scheduleOnly)for(const key of ['status','is_completed','product_id','deal_value_mrr','deal_value_setup'])delete d[key];
    const companyId = String(d.company_id || '').trim();
    if (!companyId) throw Error('Selecione a empresa vinculada à demonstração.');
    if (!p.all_companies && !p.companies.includes(companyId)) throw Error('Você não tem acesso a esta empresa.');

    let previous: any = null;
    if (d.id) {
      const result = await db.from('cm_demonstrations').select('*').eq('id', d.id).eq('tenant_id', tenantId).is('archived_at', null).single();
      previous = result.data;
      if (result.error || !previous || (!p.all_companies && !p.companies.includes(previous.company_id))) throw Error('Demonstração não encontrada.');
    }

    const scheduledDate = demoDate(d.current_scheduled_date ?? d.first_scheduled_date ?? previous?.current_scheduled_date ?? null);
    if (previous && previous.company_id !== companyId) throw Error('A empresa vinculada não pode ser alterada nesta edição.');
    if (previous && !isManager && previous.sdr_id !== p.id && previous.closer_id !== p.id) throw Error('Você não pode editar esta demonstração.');
    if(previous&&demoTerminal(previous.status)) throw Error('Oportunidade encerrada; histórico preservado.');
    if(previous&&!sameDemoDate(scheduledDate,previous.current_scheduled_date)) throw Error('Use Reagendar para alterar a data e preservar o histórico.');

    const leadFields=demoLeadFields(d);
    let operationalRules:any=await readDemoRules(db,companyId),scheduleDetails:any=previous?.schedule_details;
    const validateOperational=scheduleOnly||operationalRules.configured;
    if(validateOperational){
      if(!scheduledDate)throw Error('Informe a data do agendamento.');
      const {data:categories,error}=await db.from('cm_demo_categories').select('*').eq('company_id',companyId);
      if(error)throw Error('Não foi possível consultar categorias.');
      let oldLead:any=null;
      if(previous?.lead_id){const old=await db.from('cm_leads').select('*').eq('id',previous.lead_id).eq('company_id',companyId).maybeSingle();if(old.error)throw old.error;oldLead=old.data;}
      if(leadFields.phone&&leadFields.phone!==oldLead?.phone){let digits=String(leadFields.phone).replace(/\D/g,'');if(digits.length>11&&digits.startsWith('55'))digits=digits.slice(2);if(![10,11].includes(digits.length))throw Error('Informe um telefone com DDD e 10 ou 11 dígitos.');leadFields.phone=digits;}
      for(const [key,kind] of [['segment','segment'],['contact_role','role']]){
        const value=leadFields[key];if(value&&value!==oldLead?.[key]&&!demoCategoryAllowed(categories||[],kind,value))throw Error('Selecione uma categoria cadastrada.');
      }
      if(operationalRules.requirePhone&&!(leadFields.phone===undefined?oldLead?.phone:leadFields.phone))throw Error('Informe o telefone do lead.');
      if(operationalRules.requireSegment&&!(leadFields.segment===undefined?oldLead?.segment:leadFields.segment))throw Error('Informe o segmento do lead.');
      if(d.schedule_details!==undefined||!previous){
        const incoming=d.schedule_details||{},old=previous?.schedule_details||{},details:any={...old};
        for(const kind of ['origin','meeting_type','channel']){const value=demoText(incoming[kind]??old[kind],120,'Categoria');if(value!==old[kind]&&!demoCategoryAllowed(categories||[],kind,value))throw Error('Selecione uma categoria cadastrada.');details[kind]=value;}
        const duration=incoming.duration??old.duration??operationalRules.duration;if(!Number.isInteger(duration)||duration<5||duration>480)throw Error('Duração inválida.');details.duration=duration;
        for(const [key,max] of [['meeting_link',1000],['next_action',500]] as any)details[key]=demoText(incoming[key]??old[key],max,'Detalhe');
        if(details.meeting_link&&!/^https?:\/\//i.test(details.meeting_link))throw Error('Informe um link de reunião HTTP ou HTTPS.');
        details.priority=incoming.priority??old.priority??'normal';if(!['low','normal','high'].includes(details.priority))throw Error('Prioridade inválida.');
        if(Object.prototype.hasOwnProperty.call(incoming,'scheduled_by_name'))details.scheduled_by_name=demoText(incoming.scheduled_by_name,160,'Nome de quem agendou');
        else if(!previous)details.scheduled_by_name=demoText(p.name,160,'Nome de quem agendou');
        details.timezone='America/Sao_Paulo';details.scheduled_by=previous?(old.scheduled_by??null):p.id;scheduleDetails=details;
      }
    }
    if (Object.prototype.hasOwnProperty.call(leadFields,'company_name')&&!leadFields.company_name) throw Error('Informe o nome da empresa/lead.');
    const status=d.status ?? previous?.status ?? 'agendado';
    if (!demoStatuses.includes(status)) throw Error('Status da demonstração inválido.');
    if(status==='trial'&&previous?.status!=='trial')throw Error('Registre o Trial pela proposta aceita.');
    if(demoTerminal(status)) throw Error('Use o aceite da proposta ou Registrar perda para encerrar a oportunidade.');
    if(['demo_follow_up','trial'].includes(status)&&!previous?.is_completed)throw Error('Confirme o comparecimento antes de avançar.');
    if(previous?.is_completed&&['agendado','aguardando_reagendamento'].includes(status)&&status!==previous.status) throw Error('Use a ação de comparecimento para corrigir uma demonstração realizada.');
    const mrr=demoMoney(d.deal_value_mrr ?? previous?.deal_value_mrr ?? 0);
    const setup=demoMoney(d.deal_value_setup ?? previous?.deal_value_setup ?? 0);
    const notes=demoText(d.notes === undefined ? previous?.notes : d.notes,5000,'Observação');
    if(d.is_completed!==undefined&&typeof d.is_completed!=='boolean') throw Error('Conclusão da demonstração inválida.');
    const selection={sdr_id:d.sdr_id===undefined?previous?.sdr_id??null:d.sdr_id||null,closer_id:d.closer_id===undefined?previous?.closer_id??(previous?null:p.id):d.closer_id||null,product_id:d.product_id===undefined?previous?.product_id??null:d.product_id||null};
    if(!isManager&&previous&&(selection.sdr_id!==(previous.sdr_id??null)||selection.closer_id!==(previous.closer_id??null)))throw Error('Somente gestores podem transferir responsáveis.');
    if(!isManager&&!previous&&![selection.sdr_id,selection.closer_id].includes(p.id))throw Error('Atribua a demonstração ao responsável que está registrando.');
    const selectionChanged=!previous||Object.entries(selection).some(([k,v])=>v!==(previous[k]??null));
    if(validateOperational&&!previous?.is_completed&&(!previous||selectionChanged||scheduleDetails?.duration!==previous?.schedule_details?.duration))await validateDemoSlot(db,companyId,scheduledDate,selection,scheduleDetails,operationalRules,previous?.id,!previous);
    if(Array.isArray(previous?.commercial_items)){
      if(selection.product_id!==(previous.product_id??null)||mrr!==Number(previous.deal_value_mrr)||setup!==Number(previous.deal_value_setup))throw Error('Altere as condições comerciais na Ficha 360.');
      if(selectionChanged)for(const item of previous.commercial_items)await demoCommercialSelection(db,companyId,{...selection,product_id:item.productId});
    }
    if(selectionChanged)await demoCommercialSelection(db,companyId,selection);
    let leadId = previous?.lead_id;
    let lead: any;
    if (leadId && Object.keys(leadFields).length) {
      const { data, error } = await db.from('cm_leads').update(leadFields)
        .eq('tenant_id', tenantId).eq('company_id', companyId).eq('id', leadId).select().single();
      if (error || !data) throw Error('Não foi possível salvar os dados do lead.');
      lead = data;
    } else if (!leadId) {
      if (!leadFields.company_name) throw Error('Informe o nome da empresa/lead.');
      const { data, error } = await db.from('cm_leads').insert({tenant_id: tenantId, company_id: companyId, ...leadFields}).select().single();
      if (error || !data) throw Error('Não foi possível cadastrar o lead.');
      lead = data;
      leadId = data.id;
    } else {
      const {data,error}=await db.from('cm_leads').select('*').eq('tenant_id',tenantId).eq('company_id',companyId).eq('id',leadId).single();
      if(error||!data) throw Error('Lead vinculado indisponível.');
      lead=data;
    }

    const fields = {
      tenant_id: tenantId,
      company_id: companyId,
      lead_id: leadId,
      ...selection,
      status,
      is_completed: status==='realizado' || (d.is_completed === undefined ? !!previous?.is_completed : d.is_completed === true),
      current_scheduled_date: scheduledDate,
      deal_value_mrr: mrr,
      deal_value_setup: setup,
      notes,
      ...(scheduleOnly&&scheduleDetails?{schedule_details:scheduleDetails}:{}),
      updated_at: new Date().toISOString()
    };
    const completion=fields.is_completed&&!previous?.completed_date?{completed_date:new Date().toISOString()}:{};
    const completionFields=completion.completed_date?{...completion,cycle_days:scheduledDate?Math.max(0,Math.round((Date.parse(completion.completed_date)-Date.parse(previous?.first_scheduled_date||scheduledDate))/86400000)):null}:{};

    let result: any;
    if (d.id) {
      const { data, error } = await db.from('cm_demonstrations').update({...fields,...completionFields, first_scheduled_date: previous.first_scheduled_date || scheduledDate}).is('archived_at', null).eq('id', d.id).eq('tenant_id', tenantId).select().single();
      if (error) throw error;
      result = data;
    } else {
      const { data, error } = await db.from('cm_demonstrations').insert({
        ...fields,
        ...completionFields,
        first_scheduled_date: scheduledDate,
        reschedule_count: 0
      }).select().single();
      if (error) throw error;
      result = data;
    }

    if (!result?.id) throw Error('Não foi possível confirmar o salvamento da demonstração.');
    await db.from('cm_audit').insert({ actor: p.id, action: 'demo-save' });
    return { saved: true, demo: result, lead };
  }

  // 3. Reagendamento operacional com registro de histórico
  if (input.action === 'demo-reschedule') {
    const { demoId, newDate, reason } = input;
    if (!demoId || !demoDate(newDate)) throw Error('Dados do reagendamento incompletos.');
    const normalizedReason=demoText(reason,1000,'Motivo');

    const { data: demo, error: fetchErr } = await db.from('cm_demonstrations').select('*').eq('id', demoId).eq('tenant_id', tenantId).single();
    if (fetchErr || !canOperate(demo)) throw Error('Demonstração não encontrada.');
    if(demoTerminal(demo.status)||demo.is_completed) throw Error('Demonstração concluída ou encerrada não pode ser reagendada.');
    if(sameDemoDate(demo.current_scheduled_date,newDate)) return {rescheduled:true,demo,unchanged:true};
    const rules=await readDemoRules(db,demo.company_id);
    if(input.operational===true||rules.configured){if(rules.requireRescheduleReason&&!normalizedReason)throw Error('Informe o motivo da remarcação.');const {data:categories,error}=await db.from('cm_demo_categories').select('*').eq('company_id',demo.company_id);if(error)throw error;if(!demoCategoryAllowed(categories||[],'reschedule',input.reasonCategory))throw Error('Selecione o motivo cadastrado.');await validateDemoSlot(db,demo.company_id,newDate,demo,demo.schedule_details,rules,demo.id,true);}

    // Grava log do reagendamento
    const {error:logErr}=await db.from('cm_reschedule_logs').insert({
      demonstration_id: demoId,
      previous_date: demo.current_scheduled_date,
      new_date: newDate,
      reason: normalizedReason,
      ...(input.operational===true?{reason_category:demoText(input.reasonCategory,120,'Motivo')}:{}),
      actor_id: p.id
    });
    if(logErr) throw Error('Não foi possível preservar o histórico do reagendamento.');

    // Atualiza a demonstração
    const { data: updated, error: updErr } = await db.from('cm_demonstrations').update({
      current_scheduled_date: newDate,
      first_scheduled_date: demo.first_scheduled_date || newDate,
      reschedule_count: (demo.reschedule_count || 0) + (demo.current_scheduled_date ? 1 : 0),
      status: 'agendado',
      is_completed: false,
      updated_at: new Date().toISOString()
    }).eq('id', demoId).select().single();

    if (updErr) throw updErr;
    await db.from('cm_audit').insert({ actor: p.id, action: 'demo-reschedule' });
    return { rescheduled: true, demo: updated };
  }

  // 4. Atualização de Status / Comparecimento (Show Rate)
  if (input.action === 'demo-status-update') {
    const { demoId, status, isCompleted, lossReason } = input;
    if (!demoId || !demoStatuses.includes(status)||['fechado','trial'].includes(status)||(isCompleted!==undefined&&typeof isCompleted!=='boolean')) throw Error('Dados de status inválidos. Registre o aceite da proposta para preparar a contratação.');

    const { data: demo, error: fetchErr } = await db.from('cm_demonstrations').select('*').eq('id', demoId).eq('tenant_id', tenantId).single();
    if (fetchErr || !canOperate(demo)) throw Error('Demonstração não encontrada.');
    if(demoTerminal(demo.status)) throw Error('Oportunidade encerrada; histórico preservado.');
    if(demo.is_completed&&['agendado','aguardando_reagendamento'].includes(status))throw Error('O comparecimento já foi confirmado; preserve o histórico.');
    if(status==='demo_follow_up'&&!demo.is_completed)throw Error('Confirme o comparecimento antes de avançar.');
    if(['agendado','aguardando_reagendamento'].includes(status)&&isCompleted===true||status==='demo_follow_up'&&isCompleted===false)throw Error('Status incompatível com o comparecimento.');
    const configuredRules=await readDemoRules(db,demo.company_id),rules=input.operational===true||configuredRules.configured?configuredRules:null;
    if(status==='perdido'&&(!rules||rules.requireLossReason)&&!demoText(lossReason,1000,'Motivo')) throw Error('Informe o motivo da perda.');
    if(rules&&status==='aguardando_reagendamento'&&rules.noShowGrace&&Date.now()<Date.parse(demo.current_scheduled_date)+rules.noShowGrace*60000)throw Error('Aguarde a tolerância para registrar no-show.');
    if(rules&&status==='aguardando_reagendamento'&&rules.requireNoShowReason&&!demoText(input.noShowReason,1000,'Motivo'))throw Error('Informe o motivo do no-show.');
    if(rules&&['perdido','aguardando_reagendamento'].includes(status)){const {data:categories,error}=await db.from('cm_demo_categories').select('*').eq('company_id',demo.company_id);if(error)throw error;if(!demoCategoryAllowed(categories||[],status==='perdido'?'loss':'no_show',input.reasonCategory))throw Error('Selecione o motivo cadastrado.');}

    const updates: any = {
      status,
      updated_at: new Date().toISOString()
    };

    if (isCompleted !== undefined || status==='realizado') {
      updates.is_completed = status==='perdido' ? !!demo.is_completed : status==='realizado' ? true : (isCompleted??!!demo.is_completed);
      if (updates.is_completed && !demo.completed_date) {
        const completedAt = new Date().toISOString();
        updates.completed_date = completedAt;
        const start = (demo.first_scheduled_date ? Date.parse(demo.first_scheduled_date) : NaN);
        const finish = new Date(completedAt).getTime();
        updates.cycle_days = Number.isFinite(start) ? Math.max(0, Math.round((finish - start) / (1000 * 60 * 60 * 24))) : null;
      }
    }

    if (status === 'perdido' && lossReason) {
      updates.loss_reason = demoText(lossReason,1000,'Motivo');
    }
    if(rules&&['perdido','aguardando_reagendamento'].includes(status)){
      const old=demo.schedule_details||{},category=demoText(input.reasonCategory,120,'Motivo'),note=demoText(input.noShowReason,1000,'Motivo');
      updates.schedule_details={...old,...(status==='perdido'?{loss_reason:category}:{no_show_reason:category,no_show_notes:note,no_show_history:[...(old.no_show_history||[]),{category,note,at:new Date().toISOString(),by:p.id}]})};
    }

    const { data: updated, error: updErr } = await db.from('cm_demonstrations').update(updates).eq('id', demoId).select().single();
    if (updErr) throw updErr;

    await db.from('cm_audit').insert({ actor: p.id, action: 'demo-status-update' });
    return { updated: true, demo: updated };
  }

  // 5. Fechamento de Venda com Registro de Comissões
  if (input.action === 'demo-close-sale') {
    const { demoId } = input;
    if (!demoId) throw Error('Identificador da demonstração inválido.');

    const { data: demo, error: fetchErr } = await db.from('cm_demonstrations').select('*').eq('id', demoId).eq('tenant_id', tenantId).single();
    if (fetchErr || !canOperate(demo)) throw Error('Demonstração não encontrada.');
    if(demo.status==='perdido') throw Error('Oportunidade perdida; histórico preservado.');
    const {data:priorCommission,error:priorError}=await db.from('cm_sales_commissions').select('*').eq('demonstration_id',demoId).maybeSingle();
    if(priorError) throw Error('Não foi possível conferir o histórico da venda.');
    if(priorCommission) return {closed:true,commission:priorCommission,unchanged:true};
    if(demo.status==='fechado') throw Error('Venda já encerrada. Confira o histórico antes de corrigir.');

    throw Error('Registre o aceite da proposta comercial e prepare o contrato. O fechamento financeiro será concluído no fluxo central.');
  }

  // 6. Alteração do status de pagamento da comissão (pendente -> aprovado -> pago -> cancelado)
  if (input.action === 'demo-commission-status') {
    if (!isManager) throw Error('Apenas gestores ou administradores podem alterar o status do pagamento.');
    const { commissionId, statusPayment } = input;
    if (!commissionId || !['pendente', 'aprovado', 'pago', 'cancelado'].includes(statusPayment)) {
      throw Error('Status de pagamento inválido.');
    }
    const {data:commission,error:commissionError}=await db.from('cm_sales_commissions').select('demonstration_id').eq('id',commissionId).maybeSingle();
    if(commissionError||!commission)throw Error('Comissão não encontrada.');
    const {data:demo,error:demoError}=await db.from('cm_demonstrations').select('*').eq('id',commission.demonstration_id).maybeSingle();
    if(demoError||!canOperate(demo))throw Error('Comissão não autorizada.');
    const { data: updated, error: updErr } = await db.from('cm_sales_commissions').update({
      status_payment: statusPayment
    }).eq('id', commissionId).select().single();
    if (updErr) throw updErr;

    await db.from('cm_audit').insert({ actor: p.id, action: 'demo-commission-status' });
    return { updated: true, commission: updated };
  }

  // 7. Transferência / Atribuição de Equipe (SDR / Closer)
  if (input.action === 'demo-assign') {
    if(!isManager)throw Error('Somente gestores podem atribuir demonstrações.');
    const { demoId, closerId, sdrId, productId } = input;
    if (!demoId) throw Error('Demonstração não informada.');
    const {data:demo,error:demoError}=await db.from('cm_demonstrations').select('*').eq('id',demoId).maybeSingle();
    if(demoError||!canOperate(demo))throw Error('Demonstração não encontrada.');
    if(demoTerminal(demo.status))throw Error('Oportunidade encerrada; histórico preservado.');
    const selection={closer_id:closerId===undefined?demo.closer_id??null:closerId||null,sdr_id:sdrId===undefined?demo.sdr_id??null:sdrId||null,product_id:productId===undefined?demo.product_id??null:productId||null};
    const hasItems=input.commercialItems!==undefined;
    if(!hasItems&&!Object.entries(selection).some(([key,value])=>value!==(demo[key]??null)))return {updated:true,demo,unchanged:true};
    const teamIds=await demoCommercialSelection(db,demo.company_id,selection);
    const assignmentRules=await readDemoRules(db,demo.company_id);if((input.operational===true||assignmentRules.configured)&&!demo.is_completed&&demo.current_scheduled_date)await validateDemoSlot(db,demo.company_id,demo.current_scheduled_date,selection,demo.schedule_details,assignmentRules,demo.id,false);
    let commercialUpdate={};
    if(hasItems){
      if(!Array.isArray(input.commercialItems)||input.commercialItems.length>20)throw Error('Seleção comercial inválida.');
      const {data:catalog,error}=await db.from('cm_state').select('data').eq('id',1).single();
      if(error||!catalog?.data)throw Error('Catálogo indisponível.');
      const seen=new Set(),items:any[]=[];
      let plans=0,mrr=0,setup=0;
      for(const line of input.commercialItems){
        const product=catalog.data.products?.find((v:any)=>v.id===line?.productId&&v.company===demo.company_id&&!v.archived);
        if(!product||seen.has(product.id))throw Error('Item comercial inválido ou repetido.');
        seen.add(product.id);
        const quantity=line.quantity;
        const quantified=product.catalogKind==='module'&&(/usu[aá]rio|ve[ií]culo/i.test(product.unit||'')||/usu[aá]rio|ve[ií]culo/i.test(product.name));
        if(!Number.isInteger(quantity)||quantity<1||quantity>(product.maxQuantity??(quantified?10000:1)))throw Error('Quantidade inválida.');
        if(product.catalogKind!=='module'){plans++;if(product.id!==selection.product_id)throw Error('Plano principal inválido.');}
        const monthly=demoMoney(line.monthly),implementation=demoMoney(line.setup);
        await demoCommercialSelection(db,demo.company_id,{...selection,product_id:product.id});
        if(product.type==='Recorrente')mrr+=Math.round(monthly*100)*quantity;
        setup+=Math.round(implementation*100)*quantity;
        items.push({productId:product.id,quantity,monthly,setup:implementation});
      }
      if(plans>1||(items.length?!seen.has(selection.product_id):selection.product_id!==null))throw Error('Plano ou módulo principal inválido.');
      commercialUpdate={commercial_items:items,deal_value_mrr:demoMoney(mrr/100),deal_value_setup:demoMoney(setup/100)};
    }else if(Array.isArray(demo.commercial_items)){
      if(selection.product_id!==(demo.product_id??null))throw Error('Altere as condições comerciais na Ficha 360.');
      for(const item of demo.commercial_items)await demoCommercialSelection(db,demo.company_id,{...selection,product_id:item.productId});
    }
    const { data: updated, error: updErr } = await db.from('cm_demonstrations').update({
      ...selection,
      ...commercialUpdate,
      updated_at: new Date().toISOString()
    }).eq('id', demoId).select().single();
    if (updErr) throw updErr;

    await db.from('cm_audit').insert({ actor: p.id, action: 'demo-assign' });
    return { updated: true, demo: updated, teamIds };
  }

  // 8. Listagem de logs de webhook para a página de Automações
  if (input.action === 'webhook-logs-list') {
    if (!isManager) throw Error('Apenas administradores e gestores podem visualizar os logs de automação.');
    let q=db.from('cm_webhook_logs').select('id,company_id,event,deal_id,status_code,status_text,created_at');
    if(!p.all_companies)q=q.in('company_id',p.companies||[]);
    const limit=Math.min(100,Math.max(1,Number.isInteger(input.limit)?input.limit:50));
    const { data: logs, error: logsErr } = await q.order('created_at', { ascending: false }).limit(limit);
    if (logsErr) throw logsErr;
    return { logs: logs || [] };
  }

  throw Error('Ação de demonstrações inválida.');
}

// 8. Processador do Webhook CRM DataCrazy
export async function handleCrmWebhook(db: any, payload: any, connection: {tenantId:string;companyId:string}) {
  const rawEvent=payload?.event ?? payload?.action;
  const event = typeof rawEvent==='string' ? rawEvent.trim().slice(0,100) : '';
  const rawData = payload?.data ?? payload;
  const {tenantId,companyId}=connection;
  if(!payload||typeof payload!=='object'||Array.isArray(payload)||!rawData||typeof rawData!=='object'||Array.isArray(rawData))return {ok:false,error:'Evento inválido.',status:400};
  const data={...rawData};
  if([payload.company_id,data.company_id].some(v=>v!=null&&v!==companyId)||[payload.tenant_id,data.tenant_id].some(v=>v!=null&&v!==tenantId))return {ok:false,error:'Empresa não corresponde à conexão cadastrada.',status:400};
  const rawDealId=data.deal_id ?? data.id ?? data.crm_deal_id;
  const crmDealId = typeof rawDealId==='string'||Number.isSafeInteger(rawDealId) ? String(rawDealId).trim() : '';

  const recordLog = async (res: any) => {
    try {
      const {error}=await db.from('cm_webhook_logs').insert({
        tenant_id: tenantId,
        company_id: companyId,
        event: event || 'unknown',
        deal_id: crmDealId || null,
        status_code: res.status || (res.ok ? 200 : 400),
        status_text: res.ok ? 'success' : 'error',
        payload: {event,company_id:companyId,deal_id:crmDealId||null},
        response: {ok:res.ok,action:res.action||null},
        error_message: res.ok?null:'Evento não processado.',
        created_at: new Date().toISOString()
      });
      if(error)console.error('Não foi possível registrar o resultado da integração.');
    } catch {
      console.error('Não foi possível registrar o resultado da integração.');
    }
    return res;
  };



  if(!['demo_scheduled','demo_rescheduled','demo_no_show','demo_completed','deal_won','deal_lost'].includes(event))return await recordLog({ok:false,error:'Evento não suportado.',status:400});
  if(!crmDealId||crmDealId.length>200)return await recordLog({ok:false,error:'Identificador do negócio obrigatório.',status:400});
  let scheduledDate:string|null;
  try {
    scheduledDate=demoDate(data.scheduled_at ?? data.current_scheduled_date ?? (event==='demo_rescheduled'?data.new_date:null));
    data.completed_at=demoDate(data.completed_at);
    Object.assign(data,demoLeadFields({...data,company_name:data.company_name ?? data.title,contact_name:data.contact_name ?? data.name}));
    for(const key of ['mrr','setup','deal_value_mrr','deal_value_setup','sdr_commission_amount','closer_commission_amount']) if(data[key]!=null)data[key]=demoMoney(data[key]);
    for(const key of ['sdr_email','closer_email']) if(data[key]!=null)data[key]=demoText(data[key],254,'E-mail do responsável')?.toLowerCase();
    data.reason=demoText(data.reason,1000,'Motivo');
    data.scheduled_by_name=demoText(data.scheduled_by_name??data.agendado_por,160,'Nome de quem agendou');
  } catch(error:any) { return await recordLog({ok:false,error:error.message,status:400}); }
  if(event==='demo_rescheduled'&&!scheduledDate)return await recordLog({ok:false,error:'Informe a nova data da reunião.',status:400});
  const {data:existing,error:lookupError}=await db.from('cm_demonstrations').select('*').eq('crm_deal_id',crmDealId).eq('company_id',companyId).maybeSingle();
  if(lookupError)return await recordLog({ok:false,error:'Não foi possível localizar o negócio.',status:500});
  let existingDemo=existing;
  if(existingDemo?.archived_at)return await recordLog({ok:true,action:'ignored_archived',demoId:existingDemo.id});
  if(existingDemo?.status==='fechado'&&event!=='deal_won')return await recordLog({ok:true,action:'ignored_closed',demoId:existingDemo.id});
  if(existingDemo?.status==='perdido')return await recordLog({ok:true,action:'ignored_lost',demoId:existingDemo.id});
  if(existingDemo?.is_completed&&['demo_no_show','demo_rescheduled','demo_completed'].includes(event))return await recordLog({ok:true,action:'ignored_completed',demoId:existingDemo.id});

  // External product names/IDs do not identify internal catalog items. Only an
  // explicit Comissions mapping is accepted; later events preserve the link.
  let crmProductId:string|null=null;
  if(!existingDemo&&data.comissions_product_id!=null){
    try{crmProductId=demoText(data.comissions_product_id,128,'Produto');}catch(error:any){return await recordLog({ok:false,error:error.message,status:400});}
    const {data:state,error}=await db.from('cm_state').select('data').eq('id',1).single();
    if(error||!state?.data)return await recordLog({ok:false,error:'Catálogo comercial indisponível.',status:500});
    if(!crmProductId||!state.data.products?.some((v:any)=>v.id===crmProductId&&v.company===companyId&&!v.archived))return await recordLog({ok:false,error:'Produto não disponível nesta empresa.',status:400});
  }

  // 1. Localiza ou cria o lead
  let lead: any = null;
  if(existingDemo?.lead_id){const {data:found,error}=await db.from('cm_leads').select('*').eq('id',existingDemo.lead_id).eq('company_id',companyId).maybeSingle();if(error||!found)return await recordLog({ok:false,error:'Lead vinculado indisponível.',status:500});lead=found;}
  // 2. Busca SDR e Closer em cm_profiles por email caso venham no payload
  let sdrId: string | null = null;
  let closerId: string | null = null;

  if (data.sdr_email) {
    const { data: sdrProfile,error } = await db.from('cm_profiles').select('id,all_companies,companies').eq('active',true).eq('email', String(data.sdr_email).toLowerCase()).maybeSingle();
    if(error)return await recordLog({ok:false,error:'Não foi possível localizar o responsável.',status:500});
    if (sdrProfile&&(sdrProfile.all_companies||sdrProfile.companies?.includes(companyId))) sdrId = sdrProfile.id;
  }
  if (data.closer_email) {
    const { data: closerProfile,error } = await db.from('cm_profiles').select('id,all_companies,companies').eq('active',true).eq('email', String(data.closer_email).toLowerCase()).maybeSingle();
    if(error)return await recordLog({ok:false,error:'Não foi possível localizar o responsável.',status:500});
    if (closerProfile&&(closerProfile.all_companies||closerProfile.companies?.includes(companyId))) closerId = closerProfile.id;
  }

  if(!existingDemo&&crmProductId){try{await demoCommercialSelection(db,companyId,{product_id:crmProductId,sdr_id:sdrId,closer_id:closerId});}catch(error:any){return await recordLog({ok:false,error:error.message,status:400});}}

  if (!lead && data.email) {
    const { data: found,error } = await db.from('cm_leads').select('*').eq('company_id',companyId).eq('email', String(data.email).toLowerCase()).maybeSingle();
    if(error)return await recordLog({ok:false,error:'Não foi possível localizar o lead.',status:500});lead = found;
  }
  if (!lead && data.phone) {
    const { data: found,error } = await db.from('cm_leads').select('*').eq('company_id',companyId).eq('phone', String(data.phone)).maybeSingle();
    if(error)return await recordLog({ok:false,error:'Não foi possível localizar o lead.',status:500});lead = found;
  }

  if (!lead) {
    if(!data.company_name&&!data.email&&!data.phone)return await recordLog({ok:false,error:'Informe os dados do lead para cadastrar o negócio.',status:400});
    const { data: newLead, error: leadErr } = await db.from('cm_leads').insert({
      tenant_id: tenantId,
      company_id: companyId,
      company_name: data.company_name || 'Lead CRM',
      contact_name: data.contact_name || null,
      phone: data.phone || null,
      email: data.email ? String(data.email).toLowerCase() : null,
      segment: data.segment || null
      ,...(data.cnpj?{cnpj:data.cnpj}:{})
    }).select().single();
    if (leadErr) return await recordLog({ ok: false, error: 'Não foi possível cadastrar o lead.', status: 500 });
    lead = newLead;
  }

  // 4. Trata os eventos do DataCrazy
  if (event === 'demo_scheduled') {
    if (existingDemo) {
      return await recordLog({ ok: true, message: 'Demonstração já cadastrada (idempotente).', demoId: existingDemo.id });
    }

    const { data: demo, error: demoErr } = await db.from('cm_demonstrations').insert({
      tenant_id: tenantId,
      company_id: companyId,
      crm_deal_id: crmDealId || null,
      lead_id: lead.id,
      sdr_id: sdrId,
      closer_id: closerId,
      product_id: crmProductId,
      status: 'agendado',
      is_completed: false,
      first_scheduled_date: scheduledDate,
      current_scheduled_date: scheduledDate,
      reschedule_count: 0,
      ...(data.scheduled_by_name?{schedule_details:{scheduled_by_name:data.scheduled_by_name,timezone:'America/Sao_Paulo'}}:{}),
      deal_value_mrr: Number(data.mrr ?? data.deal_value_mrr ?? 0),
      deal_value_setup: Number(data.setup ?? data.deal_value_setup ?? 0)
    }).select().single();

    if (demoErr) return await recordLog({ ok: false, error: 'Não foi possível cadastrar a demonstração.', status: 500 });
    return await recordLog({ ok: true, action: 'created', demoId: demo.id });
  }

  if (event === 'demo_rescheduled' && !scheduledDate) return await recordLog({ok:false,error:'Informe a nova data da reunião.',status:400});

  // Se não existir demonstração para os eventos seguintes, inicializa a base primeiro
  if (!existingDemo) {
    const { data: demo, error: demoErr } = await db.from('cm_demonstrations').insert({
      tenant_id: tenantId,
      company_id: companyId,
      crm_deal_id: crmDealId || null,
      lead_id: lead.id,
      sdr_id: sdrId,
      closer_id: closerId,
      product_id: crmProductId,
      status: 'agendado',
      is_completed: false,
      first_scheduled_date: scheduledDate,
      current_scheduled_date: scheduledDate,
      reschedule_count: 0,
      ...(data.scheduled_by_name?{schedule_details:{scheduled_by_name:data.scheduled_by_name,timezone:'America/Sao_Paulo'}}:{}),
      deal_value_mrr: Number(data.mrr ?? data.deal_value_mrr ?? 0),
      deal_value_setup: Number(data.setup ?? data.deal_value_setup ?? 0)
    }).select().single();
    if (demoErr) return await recordLog({ ok: false, error: 'Não foi possível cadastrar a demonstração.', status: 500 });
    existingDemo = demo;
  }

  if (event === 'demo_rescheduled') {
    const {data:action,error}=await db.rpc('cm_crm_reschedule',{p_demo:existingDemo.id,p_date:scheduledDate,p_reason:String(data.reason||'Remarcação via CRM DataCrazy')});
    if(error||action==='not_found'||!action)return await recordLog({ok:false,error:'Não foi possível registrar o reagendamento.',status:500});
    return await recordLog({ok:true,action,demoId:existingDemo.id});
  }

  if (event === 'demo_no_show') {
    const {error}=await db.from('cm_demonstrations').update({
      status: 'aguardando_reagendamento',
      is_completed: false,
      updated_at: new Date().toISOString()
    }).eq('id', existingDemo.id);
    if(error)return await recordLog({ok:false,error:'Não foi possível atualizar a demonstração.',status:500});
    return await recordLog({ ok: true, action: 'no_show', demoId: existingDemo.id });
  }

  if (event === 'demo_completed') {
    const completedAt = existingDemo.completed_date || data.completed_at || new Date().toISOString();
    const start = (existingDemo.first_scheduled_date ? Date.parse(existingDemo.first_scheduled_date) : NaN);
    const finish = new Date(completedAt).getTime();
    const cycleDays = Number.isFinite(start) ? Math.max(0, Math.round((finish - start) / (1000 * 60 * 60 * 24))) : null;

    const {error}=await db.from('cm_demonstrations').update({
      status: 'realizado',
      is_completed: true,
      completed_date: completedAt,
      cycle_days: cycleDays,
      updated_at: new Date().toISOString()
    }).eq('id', existingDemo.id);
    if(error)return await recordLog({ok:false,error:'Não foi possível atualizar a demonstração.',status:500});
    return await recordLog({ ok: true, action: 'completed', demoId: existingDemo.id });
  }

  if (event === 'deal_won') {
    const linked=await db.from('cm_proposals').select('id').eq('company',companyId).eq('data->>demonstrationId',existingDemo.id).in('data->>status',['draft','sent','accepted']).limit(1);
    if(linked.error)return await recordLog({ok:false,error:'Não foi possível conferir a proposta vinculada.',status:500});
    if(linked.data?.length)return await recordLog({ok:true,action:'managed_by_proposal',demoId:existingDemo.id});

    const mrr=Number(data.mrr??data.deal_value_mrr??existingDemo.deal_value_mrr??0);
    const setup=Number(data.setup??data.deal_value_setup??existingDemo.deal_value_setup??0);
    const {data:action,error}=await db.rpc('cm_crm_close_sale',{p_demo:existingDemo.id,p_mrr:mrr,p_setup:setup,p_sdr:Number(data.sdr_commission_amount||0),p_closer:Number(data.closer_commission_amount||0)});
    if(error||action==='not_found'||!action)return await recordLog({ok:false,error:'Não foi possível registrar o fechamento.',status:500});
    return await recordLog({ok:true,action,demoId:existingDemo.id});
  }

  if (event === 'deal_lost') {
    const {error}=await db.from('cm_demonstrations').update({
      status: 'perdido',
      loss_reason: data.reason || 'Perdido no CRM DataCrazy',
      updated_at: new Date().toISOString()
    }).eq('id', existingDemo.id);
    if(error)return await recordLog({ok:false,error:'Não foi possível atualizar a demonstração.',status:500});
    return await recordLog({ ok: true, action: 'lost', demoId: existingDemo.id });
  }

  return await recordLog({ ok: true, message: 'Evento recebido sem ação necessária.' });
}
