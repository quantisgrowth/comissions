// Demonstrations & CRM Commercial Commissions Module
// Manages commercial demos, reschedule logs, SLA cycle days, and CRM sales commissions.

let demosData = {
  demos: [],
  leads: [],
  reschedules: [],
  commissions: [],
  loaded: false
};

let demosSubTab = 'dashboard';
let demosLoading = false, demosLoadError = '';
const demoDashboardFilter = { from:'', to:'', agent:'all', company:'all' };
let demosStatusFilter = 'all';
let demosSdrFilter = 'all';
let demosCloserFilter = 'all';
let demosTeamFilter='all',demoTeamsLoading=false;
let demosQuery = '';
let demoAgendaView='list',demoAgendaAnchor='';
function demoAgendaOffset(day,offset){const d=new Date(day+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+offset);return d.toISOString().slice(0,10);}
function moveDemoAgenda(step){const anchor=demoAgendaAnchor||demoDashboardDay(new Date().toISOString());if(demoAgendaView==='month'){const d=new Date(anchor.slice(0,7)+'-01T12:00:00Z');d.setUTCMonth(d.getUTCMonth()+step);demoAgendaAnchor=d.toISOString().slice(0,10);}else demoAgendaAnchor=demoAgendaOffset(anchor,step*(demoAgendaView==='week'?7:1));render();}
function renderDemoAgenda(rows,leads){
  const anchor=demoAgendaAnchor||demoDashboardDay(new Date().toISOString());let first=anchor,count=1;
  if(demoAgendaView==='week'){const weekday=new Date(anchor+'T12:00:00Z').getUTCDay();first=demoAgendaOffset(anchor,-((weekday+6)%7));count=7;}
  if(demoAgendaView==='month'){first=anchor.slice(0,7)+'-01';const d=new Date(first+'T12:00:00Z');d.setUTCMonth(d.getUTCMonth()+1);d.setUTCDate(0);count=d.getUTCDate();}
  const dayRows=Array.from({length:count},(_,i)=>demoAgendaOffset(first,i));
  return `<section class="panel"><div class="panelhead"><h2>Agenda · ${esc(first.split('-').reverse().join('/'))} a ${esc(dayRows.at(-1).split('-').reverse().join('/'))}</h2><div class="demo-page-actions">${btn('Anterior','moveDemoAgenda(-1)',true)}${btn('Hoje',"demoAgendaAnchor='';render()",true)}${btn('Próximo','moveDemoAgenda(1)',true)}</div></div><div class="demo-calendar demo-calendar-view-${demoAgendaView}">${demoAgendaView==='month'?Array.from({length:(new Date(first+'T12:00:00Z').getUTCDay()+6)%7},()=>'<div class="demo-calendar-spacer" aria-hidden="true"></div>').join(''):''}${dayRows.map(day=>`<div class="demo-calendar-day"><strong>${new Date(day+'T12:00:00Z').toLocaleDateString('pt-BR',{weekday:'short',day:'2-digit',month:'2-digit',timeZone:'UTC'})}</strong>${rows.filter(d=>demoDashboardDay(d.current_scheduled_date)===day).sort((a,b)=>String(a.current_scheduled_date).localeCompare(String(b.current_scheduled_date))).map(d=>`<button class="demo-calendar-event" onclick="openLead360Modal('${actionId(d.id)}')"><b>${esc(new Date(d.current_scheduled_date).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit',timeZone:'America/Sao_Paulo'}))} · ${esc(leads.get(d.lead_id)?.company_name||'Lead')}</b><span>${esc(state.users.find(u=>u.id===d.closer_id)?.name||'Sem responsável')} · ${esc(demoStatusLabels[d.status]?.label||d.status)}</span></button>`).join('')||'<p class="small">Sem reuniões</p>'}</div>`).join('')}</div></section>`;
}
const demoCategoryCache=new Map();
function formatDemoPhone(value){const raw=String(value||''),digits=raw.replace(/\D/g,'');const local=digits.length>11&&digits.startsWith('55')?digits.slice(2):digits;if(local.length>11)return raw;const d=local;if(!d.length)return '';if(d.length<=2)return '('+d;const rest=d.slice(2),split=rest.length>8?5:4;return '('+d.slice(0,2)+') '+rest.slice(0,split)+(rest.length>split?'-'+rest.slice(split):'');}
function demoPhoneDigits(value){const digits=String(value||'').replace(/\D/g,'');return digits.length>11&&digits.startsWith('55')?digits.slice(2):digits;}
function demoWhatsApp(value){const digits=String(value||'').replace(/\D/g,'');return digits.length===10||digits.length===11?'55'+digits:digits;}
async function loadDemoCategories(id){const result=await callDemosApi('demo-categories-list',{companyId:id});demoCategoryCache.set(id,result);return result;}
function demoCategoryOptions(id,kind,current=''){const data=demoCategoryCache.get(id),values=[...(data?.defaults?.[kind]||[]).map(name=>({name,sort_order:0})),...(data?.categories||[]).filter(r=>r.kind===kind&&r.active!==false)];if(current&&!values.some(r=>r.name===current))values.push({name:current,sort_order:9999});return [['','Não informado'],...values.sort((a,b)=>(a.sort_order||0)-(b.sort_order||0)||a.name.localeCompare(b.name,'pt-BR')).map(v=>[v.name,v.name])];}
const demoConfigKinds={role:'Cargos',segment:'Categorias de segmentação',origin:'Origens do lead',meeting_type:'Tipos de reunião',channel:'Canais de reunião',loss:'Motivos de perda',reschedule:'Motivos de reagendamento',no_show:'Motivos de no-show'};
let demoConfigData=null,demoConfigCompany='',demoConfigTab='role',demoConfigSearch='',demoConfigLoading=false,demoConfigError='';
async function fetchDemoConfig(id){if(demoConfigLoading)return;demoConfigLoading=true;demoConfigError='';try{demoConfigData=await callDemosApi('demo-config-init',{companyId:id});demoConfigCompany=id;demoCategoryCache.set(id,demoConfigData);}catch(e){demoConfigError=e.message;}finally{demoConfigLoading=false;render();}}
function renderDemoConfig(){
  if(!canManage('Demonstrações'))return title('Configurações','Acesso exclusivo de gestores.');
  const choices=allowed(),cid=company==='all'?(choices.some(c=>c.id===demoConfigCompany)?demoConfigCompany:choices[0]?.id):company;
  if(!cid)return title('Configurações','Selecione uma empresa.');
  if((demoConfigCompany!==cid||!demoConfigData)&&!demoConfigLoading&&!demoConfigError)queueMicrotask(()=>fetchDemoConfig(cid));
  const picker=`<section class="panel">${select('demoConfigCompany','Empresa',choices.map(c=>[c.id,c.name]),cid).replace('<select ', '<select onchange="company=this.value;demoConfigCompany=this.value;demoConfigData=null;demoConfigError=\'\';fetchDemoConfig(this.value)" ')}<p class="small">As alterações se aplicam somente a esta empresa.</p></section>`;
  const heading=title('Configurações de agendamentos','Gerencie cadastros e regras operacionais por empresa.');
  if(demoConfigLoading||!demoConfigData||demoConfigCompany!==cid)return heading+picker+`<section class="panel">${demoConfigError?esc(demoConfigError)+btn('Tentar novamente',`demoConfigError='';fetchDemoConfig('${actionId(cid)}')`):'Carregando configurações…'}</section>`;
  const tabs=Object.entries({...demoConfigKinds,rules:'Regras de agendamento'}).map(([k,v])=>btn(v,`demoConfigTab='${k}';demoConfigSearch='';render()`,demoConfigTab!==k)).join('');
  const rows=demoConfigData.categories.filter(r=>r.kind===demoConfigTab&&r.name.toLocaleLowerCase('pt-BR').includes(demoConfigSearch.toLocaleLowerCase('pt-BR'))).sort((a,b)=>(a.sort_order||0)-(b.sort_order||0)||a.name.localeCompare(b.name,'pt-BR'));
  return heading+picker+`<div class="demo-config-tabs">${tabs}</div>`+(demoConfigTab==='rules'?renderDemoRules(demoConfigData.rules,cid):`<section class="panel"><div class="panelhead"><h2>${esc(demoConfigKinds[demoConfigTab])}</h2>${btn('+ Cadastrar',`editDemoCategory('${demoConfigTab}')`)}</div><form onsubmit="event.preventDefault();demoConfigSearch=this.elements.search.value;render()"><div class="filters"><input name="search" value="${esc(demoConfigSearch)}" placeholder="Pesquisar cadastro"><button class="btn secondary">Pesquisar</button></div></form>${table(['Nome','Ordem','Vínculos','Status','Ação'],rows.map(r=>[esc(r.name),r.sort_order??999,r.usage||0,r.active===false?'Inativo':'Ativo',productAction('edit','Editar cadastro',`editDemoCategory('${r.kind}','${actionId(r.id)}')`)]))}<p class="small">Inativar ou renomear não altera os registros históricos. Valores antigos continuam visíveis nos agendamentos existentes.</p></section>`);
}
function editDemoCategory(kind,id=null){const cid=demoConfigCompany,row=demoConfigData?.categories.find(r=>r.id===id);show(`<h2>${row?'Editar':'Cadastrar'} · ${esc(demoConfigKinds[kind])}</h2><form id="demoCategoryForm">${field('name','Nome',row?.name||'','text','required maxlength="120"')}${row?field('sortOrder','Ordem de exibição',row.sort_order??999,'number','required min="0" max="9999"')+select('active','Status',[['true','Ativo'],['false','Inativo']],String(row.active!==false)):''}${actions()}</form>`,async f=>{await callDemosApi(row?'demo-category-update':'demo-category-save',{companyId:cid,kind,name:String(f.get('name')||''),...(row?{id,active:f.get('active')==='true',sortOrder:Number(f.get('sortOrder'))}:{})});document.getElementById('modal').close();await fetchDemoConfig(cid);toast('Cadastro salvo.');});}
const demoRuleNumbers={duration:['Duração padrão (minutos)',5,480],buffer:['Intervalo entre reuniões (minutos)',0,180],minAdvance:['Antecedência mínima (minutos)',0,1440],maxAdvance:['Antecedência máxima (dias)',0,365],noShowGrace:['Tolerância de no-show (minutos)',0,120],dailyLimit:['Limite diário por responsável',0,100]};
const demoRuleFlags={blockConflicts:'Bloquear conflitos de horário',allowOutside:'Permitir fora do expediente',requireRescheduleReason:'Exigir motivo de reagendamento',requireLossReason:'Exigir motivo de perda',requireNoShowReason:'Exigir motivo de no-show',requirePhone:'Exigir telefone',requireSegment:'Exigir segmento'};
function renderDemoRules(r,cid){return `<section class="panel"><h2>Regras de agendamento</h2><p>Horário de Brasília. Zero desativa limites e tolerâncias.</p><form id="demoRulesForm" onsubmit="saveDemoRules(event,'${actionId(cid)}')"><div class="demo-config-days">${['Dom','Seg','Ter','Qua','Qui','Sex','Sáb'].map((d,i)=>`<label><input type="checkbox" name="days" value="${i}" ${r.days.includes(i)?'checked':''}> ${d}</label>`).join('')}</div><div class="demo-manual-grid">${field('start','Início do expediente',r.start,'time','required')}${field('end','Fim do expediente',r.end,'time','required')}${Object.entries(demoRuleNumbers).map(([k,[label,min,max]])=>field(k,label,r[k],'number',`required min="${min}" max="${max}" step="1"`)).join('')}</div><div class="demo-config-flags">${Object.entries(demoRuleFlags).map(([k,label])=>`<label><input type="checkbox" name="${k}" ${r[k]?'checked':''}> ${esc(label)}</label>`).join('')}</div><button class="btn" type="submit">Salvar regras</button></form></section>`;}
async function saveDemoRules(e,cid){e.preventDefault();const f=new FormData(e.target),rules={days:f.getAll('days').map(Number),start:f.get('start'),end:f.get('end')};for(const k of Object.keys(demoRuleNumbers))rules[k]=Number(f.get(k));for(const k of Object.keys(demoRuleFlags))rules[k]=f.has(k);try{await callDemosApi('demo-rules-save',{companyId:cid,rules});await fetchDemoConfig(cid);toast('Regras salvas.');}catch(err){toast(err.message);}}
async function openDemoCategoryModal(kind){
  const companies=allowed();if(!canManage('Demonstrações')||!companies.length)return;
  const cid=company==='all'?companies[0].id:company;
  const label=kind==='segment'?'Categoria de segmentação':'Cargo do lead';
  const draw=async id=>{await loadDemoCategories(id);show(`<h2>Cadastrar ${label.toLowerCase()}</h2><p>Cadastros exclusivos da empresa selecionada.</p><form id="demoCategoryForm">${select('categoryCompany','Empresa',companies.map(c=>[c.id,c.name]),id)}${field('categoryName',label,'','text','required maxlength="120"')}<p class="small">Já disponíveis: ${esc(demoCategoryOptions(id,kind).slice(1).map(v=>v[0]).join(' · '))}</p>${actions()}</form>`,async f=>{await callDemosApi('demo-category-save',{companyId:id,kind,name:String(f.get('categoryName')||'').trim()});await loadDemoCategories(id);document.getElementById('modal').close();toast('Cadastro salvo.');render();});const el=document.getElementById('f_categoryCompany');el.onchange=()=>draw(el.value).catch(e=>toast(e.message));};
  try{await draw(cid);}catch(e){toast(e.message);}
}
function openDemoSubpage(tab) {
  if (!accessibleModules().includes('Demonstrações')) return;
  if (tab === 'settings') {
    if (!canManage('Demonstrações')) return;
    demoConfigData = null;
    demoConfigError = '';
  }
  demosSubTab = tab;
  page = 'Demonstrações';
  query = '';
  render();
  document.querySelector(tab === 'dashboard' ? '#app .top h1' : '.demo-back')?.focus();
}

function renderDemoDestinations() {
  return `<div class="demo-page-actions">
    ${btn('Agendamentos',"openDemoSubpage('pipeline')")}
    ${canManage('Demonstrações') ? productAction('settings','Configurações de demonstrações',"openDemoSubpage('settings')") : ''}
  </div>`;
}

const demoStatusLabels = {
  agendado: { label: 'Agendado', color: '#1d4ed8', bg: '#dbeafe' },
  aguardando_reagendamento: { label: 'Aguardando reagendamento', color: '#b45309', bg: '#fef3c7' },
  demo_follow_up: { label: 'Follow-up pós-demo', color: '#6d28d9', bg: '#ede9fe' },
  trial: { label: 'Em Trial', color: '#0369a1', bg: '#e0f2fe' },
  realizado: { label: 'Realizada', color: '#15803d', bg: '#dcfce7' },
  fechado: { label: 'Fechado (Ganho)', color: '#047857', bg: '#d1fae5' },
  perdido: { label: 'Perdido', color: '#b91c1c', bg: '#fee2e2' }
};
const isDemoTerminal = d => ['fechado','perdido'].includes(d?.status);
function demoCompanyUsers(companyId, keep=[]){return state.users.filter(u=>keep.includes(u.id)||(u.active&&(u.all||u.companies?.includes(companyId))));}
function demoCompanyProducts(companyId, keep=null){return state.products.filter(p=>p.company===companyId&&(!p.archived||p.id===keep));}
function demoProductOptions(companyId,keep=null){return [['','Não definido'],...demoCompanyProducts(companyId,keep).map(p=>[p.id,`${p.name}${p.catalogKind==='module'?' · Módulo adicional':''}${p.archived?' · Arquivado':''}`])];}
function demoTeamNames(d){if(typeof teamsData==='undefined'||!teamsData.loaded)return null;const ids=new Set((teamsData.members||[]).filter(m=>m.active&&((m.profile_id===d.sdr_id&&m.commercial_role==='sdr')||(m.profile_id===d.closer_id&&m.commercial_role==='closer'))).map(m=>m.team_id));return teamsData.teams.filter(t=>t.active&&t.company_id===d.company_id&&ids.has(t.id)&&(!d.product_id||!teamsData.teamProducts.some(l=>l.team_id===t.id)||teamsData.teamProducts.some(l=>l.team_id===t.id&&l.product_id===d.product_id))).map(t=>t.name);}

const demoPaymentStatusLabels = {
  pendente: { label: 'Pendente', color: '#b45309', bg: '#fef3c7' },
  aprovado: { label: 'Aprovado', color: '#1d4ed8', bg: '#dbeafe' },
  pago: { label: 'Pago', color: '#15803d', bg: '#dcfce7' },
  cancelado: { label: 'Cancelado', color: '#b91c1c', bg: '#fee2e2' }
};

function demoScheduleFields(iso,brasilia=false){
  if(!iso)return {date:'',time:''};
  const d=new Date(iso);if(!Number.isFinite(d.getTime()))return {date:'',time:''};
  if(brasilia){const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(d).map(v=>[v.type,v.value]));return {date:p.year+'-'+p.month+'-'+p.day,time:p.hour+':'+p.minute};}
  const pad=n=>String(n).padStart(2,'0');
  return {date:`${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`,time:`${pad(d.getHours())}:${pad(d.getMinutes())}`};
}
function demoScheduleIso(date,time,brasilia=false){
  if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date)||typeof time!=='string'||!/^([01]\d|2[0-3]):[0-5]\d$/.test(time))throw Error('Selecione uma data e um horário válidos.');
  let d=new Date(date+'T'+time);
  if(brasilia){const target=Date.parse(date+'T'+time+'Z');d=new Date(target);for(let i=0;i<3&&Number.isFinite(d.getTime());i++){const p=demoScheduleFields(d,true),delta=target-Date.parse(p.date+'T'+p.time+'Z');if(!delta)break;d=new Date(d.getTime()+delta);}}
  const parts=demoScheduleFields(d,brasilia);
  if(!Number.isFinite(d.getTime())||parts.date!==date||parts.time!==time)throw Error('Selecione uma data e um horário válidos.');
  return d.toISOString();
}
function formatDemoDateTime(iso) {
  if (!iso) return '—';
  try {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return iso;
    return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone:'America/Sao_Paulo' }) + ' às ' +
           d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone:'America/Sao_Paulo' });
  } catch {
    return iso;
  }
}

function formatDemoDate(iso) {
  if (!iso) return '—';
  try {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return iso;
    return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
  } catch {
    return iso;
  }
}

// Comunicação com a API (Edge Function com fallback direto para PostgREST)
async function callDemosApi(action, extra = {}) {
  const result = await api(action, extra);
  if (!result || result.error) throw Error(result?.error || 'Resposta inválida do servidor.');
  return result;
}

let demosRealtimeTimer = null;
let lastKnownDemoIds = new Set();
let lastKnownDemoTimestamps = new Map();

function startDemosRealtimeSync() {
  if (demosRealtimeTimer) return;
  demosRealtimeTimer = setInterval(async () => {
    if (typeof document !== 'undefined' && document.hidden) return;
    if (typeof cloudReady !== 'undefined' && !cloudReady) return;
    if (typeof page !== 'undefined' && page !== 'Demonstrações' && page !== 'Visão geral') return;

    try {
      const res = await callDemosApi('demos-list', { companyId: 'all' });
      if (!res || !Array.isArray(res.demos)) return;

      const newDemos = res.demos;
      let hasChanges = false;
      let newLeadName = '';

      if (lastKnownDemoIds.size > 0) {
        for (const d of newDemos) {
          if (!lastKnownDemoIds.has(d.id)) {
            hasChanges = true;
            const lead = (res.leads || []).find(l => l.id === d.lead_id);
            newLeadName = lead?.company_name || lead?.contact_name || 'Novo agendamento CRM';
            break;
          } else if (lastKnownDemoTimestamps.get(d.id) !== d.updated_at) {
            hasChanges = true;
          }
        }
      }

      lastKnownDemoIds = new Set(newDemos.map(d => d.id));
      lastKnownDemoTimestamps = new Map(newDemos.map(d => [d.id, d.updated_at]));

      if (hasChanges || !demosData.loaded) {
        demosData = {
          demos: res.demos || [],
          leads: res.leads || [],
          reschedules: res.reschedules || [],
          commissions: res.commissions || [],
          loaded: true
        };

        if (newLeadName && typeof toast === 'function') {
          toast(`🔔 Nova demonstração do CRM: ${newLeadName}`);
        }

        const modal = typeof document !== 'undefined' ? document.getElementById('modal') : null;
        if (!modal || !modal.open) {
          if (typeof page !== 'undefined' && (page === 'Visão geral' || page === 'Demonstrações' && demosSubTab !== 'settings') && typeof render === 'function') {
            render();
          }
        }
      }
    } catch (e) {
      // background poll
    }
  }, 3500);
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', async () => {
    if (!document.hidden && typeof cloudReady !== 'undefined' && cloudReady && typeof page !== 'undefined' && page === 'Demonstrações') {
      await fetchDemos(true);
      if (typeof render === 'function'&&demosSubTab!=='settings') render();
    }
  });
  window.addEventListener('focus', async () => {
    if (typeof cloudReady !== 'undefined' && cloudReady && typeof page !== 'undefined' && page === 'Demonstrações') {
      await fetchDemos(true);
      if (typeof render === 'function'&&demosSubTab!=='settings') render();
    }
  });
}

async function fetchDemos(force = false) {
  if (demosLoading || (demosData.loaded && !force)) return;
  demosLoading = true;
  demosLoadError = '';
  startDemosRealtimeSync();
  try {
    const res = await callDemosApi('demos-list', { companyId: 'all' });
    if (res) {
      demosData = {
        demos: res.demos || [],
        leads: res.leads || [],
        reschedules: res.reschedules || [],
        commissions: res.commissions || [],
        loaded: true
      };
      lastKnownDemoIds = new Set((res.demos || []).map(d => d.id));
      lastKnownDemoTimestamps = new Map((res.demos || []).map(d => [d.id, d.updated_at]));
    }
  } catch (err) {
    demosLoadError = 'Não foi possível carregar as demonstrações.';
    console.error('Erro ao carregar demonstrações:', err);
  } finally {
    demosLoading = false;
  }
}

function renderDemonstrationsModule() {
  if (demosSubTab === 'settings' && !canManage('Demonstrações')) demosSubTab = 'dashboard';
  if (demosSubTab === 'dashboard') return renderDemoSubpage();
  return `<button type="button" class="btn secondary demo-back" onclick="openDemoSubpage('dashboard')">← Voltar para Demonstrações</button>` + renderDemoSubpage();
}

function renderDemoSubpage() {
  if(demosSubTab==='settings')return renderDemoConfig();
  startDemosRealtimeSync();
  if (!demosData.loaded) {
    if (!demosLoading && !demosLoadError) fetchDemos().then(() => render());
    return title('Demonstrações comerciais', 'Ciclo de vendas de agendamento a fechamento.') +
      `<section class="panel">${demosLoadError ? esc(demosLoadError) + btn('Tentar novamente','fetchDemos(true).then(render)',true) : 'Carregando demonstrações e comissões do CRM…'}</section>`;
  }

  const u = user();
  const isManager = canManage('Demonstrações');

  // Filtra por empresa ativa no sidebar
  let demos = demosData.demos.filter(d => {
    const hasCompanyAccess = !d.company_id || canAccess(d.company_id) || (u && u.all);
    if (!hasCompanyAccess) return false;
    if (company !== 'all' && d.company_id && d.company_id !== company) return false;
    // Se for vendedor, visualiza apenas demos onde é Closer ou SDR (a menos que seja gestor)
    if (!isManager && ['Vendedor', 'Colaborador'].includes(u.role)) {
      if (d.closer_id !== u.id && d.sdr_id !== u.id) return false;
    }
    return true;
  });

  const leadsMap = new Map(demosData.leads.map(l => [l.id, l]));
  const commissionsMap = new Map(demosData.commissions.map(c => [c.demonstration_id, c]));

  if (demosSubTab === 'dashboard') return title('Demonstrações', 'Acompanhe o desempenho das reuniões e das vendas.', renderDemoDestinations()) + renderDemoDashboard(demos, isManager, u);

  // Sub-aba Pipeline e Operacional de Demonstrações
  if(typeof teamsData!=='undefined'&&!teamsData.loaded&&!demoTeamsLoading){demoTeamsLoading=true;fetchTeams().then(()=>{if(teamsData.loaded&&page==='Demonstrações')render();}).finally(()=>{demoTeamsLoading=false;});}
  // Aplicação de Filtros locais
  let filteredDemos = demos.filter(d => {
    if (demosStatusFilter !== 'all' && (demosStatusFilter==='reagendado'?!(d.status==='agendado'&&d.reschedule_count>0):d.status!==demosStatusFilter||(demosStatusFilter==='agendado'&&d.reschedule_count>0))) return false;
    if (demosSdrFilter !== 'all' && d.sdr_id !== demosSdrFilter) return false;
    if (demosCloserFilter !== 'all' && d.closer_id !== demosCloserFilter) return false;
    if(demosTeamFilter!=='all'&&typeof teamsData!=='undefined'&&(!teamsData.teams.some(t=>t.id===demosTeamFilter&&t.company_id===d.company_id)||!teamsData.members.some(m=>m.team_id===demosTeamFilter&&m.active&&[d.sdr_id,d.closer_id].includes(m.profile_id))))return false;

    if (demosQuery.trim()) {
      const q = demosQuery.trim().toLowerCase();
      const lead = leadsMap.get(d.lead_id);
      const matchCompany = (lead?.company_name || '').toLowerCase().includes(q);
      const matchContact = (lead?.contact_name || '').toLowerCase().includes(q);
      const matchPhone = (lead?.phone || '').includes(q)||(/\d/.test(q)&&demoPhoneDigits(lead?.phone).includes(demoPhoneDigits(q)));
      const matchEmail = (lead?.email || '').toLowerCase().includes(q);
      const matchDeal = (d.crm_deal_id || '').toLowerCase().includes(q);
      if (!matchCompany && !matchContact && !matchPhone && !matchEmail && !matchDeal) return false;
    }
    return true;
  });

  const toolbar = renderDemosToolbar();
  const tableHtml = demoAgendaView==='list'?renderDemosTable(filteredDemos, leadsMap, commissionsMap):renderDemoAgenda(filteredDemos,leadsMap);

  return title('Agendamentos', 'Gerencie reuniões, comparecimento e remarcações.',
    `<div class="demo-page-actions">${btn('+ Novo agendamento', 'openManualDemoModal()')}</div>`
  ) +
  toolbar +
  `<div class="demo-config-tabs">${[['list','Lista'],['day','Dia'],['week','Semana'],['month','Mês']].map(([id,label])=>btn(label,`demoAgendaView='${id}';render()`,demoAgendaView!==id)).join('')}</div>`+
  tableHtml;
}

// Barra de Filtros Operacionais
let demoFiltersExpanded = false;
function renderDemosToolbar() {
  const users = state.users.filter(person => person.active).map(person => [person.id,person.name]);
  const teamOptions = typeof teamsData !== 'undefined' && teamsData.loaded
    ? teamsData.teams.filter(team => team.active && canAccess(team.company_id) && (company === 'all' || company === team.company_id)).map(team => [team.id,team.name])
    : [];
  const filter = (key, label, options, current) =>
    select(key,label,options,current).replace('<select ',`<select onchange="${key}=this.value;render()" `);
  const advanced = `<div class="operational-filter-grid">
    ${filter('demosSdrFilter','SDR',[['all','Todos os SDRs'],...users],demosSdrFilter)}
    ${filter('demosCloserFilter','Closer',[['all','Todos os Closers'],...users],demosCloserFilter)}
    ${typeof teamsData!=='undefined'&&teamsData.loaded ? filter('demosTeamFilter','Time comercial',[['all','Todos os times'],...teamOptions],demosTeamFilter) : ''}
    ${btn('Limpar filtros', 'demosQuery="";demosStatusFilter="all";demosSdrFilter="all";demosCloserFilter="all";demosTeamFilter="all";render();', true)}
  </div>`;
  return `<div class="operational-controls demo-list-controls">
    <div class="commission-search">${ComissionsIcons.svg('search',18)}${financeSearch('demoAgendaSearch',demosQuery,'demosQuery').replace('Buscar por contrato ou cliente','Buscar demonstrações').replace('Buscar código do contrato ou cliente…','Empresa, contato, e-mail ou telefone…')}</div>
    ${filter('demosStatusFilter','Status',[['all','Todos os status'],['reagendado','Reagendado'],...Object.entries(demoStatusLabels).map(([id,info])=>[id,info.label])],demosStatusFilter)}
    ${filterDisclosure('Filtros',advanced,{open:demoFiltersExpanded,toggle:'demoFiltersExpanded=!this.parentElement.open',count:[demosSdrFilter,demosCloserFilter,demosTeamFilter].filter(value=>value!=='all').length})}
  </div>`;
}

// Tabela Operacional de Demonstrações
function demoIcon(icon,label,action){return productAction(icon==='calendar'?'reschedule':icon,label,action);}
function renderDemosTable(demos, leadsMap, commissionsMap) {
  if(!demos.length)return '<section class="panel empty"><h2>Nenhum agendamento encontrado</h2><p>Ajuste os filtros ou cadastre um novo agendamento.</p></section>';
  const rows=demos.map(d=>{
    const lead=leadsMap.get(d.lead_id)||{},id=actionId(d.id),closer=state.users.find(u=>u.id===d.closer_id),sdr=state.users.find(u=>u.id===d.sdr_id),status=demoStatusLabels[d.status]||{label:d.status,color:'#374151',bg:'#f3f4f6'};
    const statusText=d.status==='agendado'&&d.reschedule_count>0?'Reagendado':status.label;
    const leadHtml=`<a href="#" onclick="openLead360Modal('${id}');return false"><strong>${esc(lead.contact_name||'Sem contato')}</strong></a>${lead.phone?`<div class="small">${esc(formatDemoPhone(lead.phone))}</div>`:''}`;
    const companyHtml=`<strong>${esc(lead.company_name||'Sem empresa')}</strong><div class="small">${esc(companyName(d.company_id))}</div>`;
    const responsible=`<strong>${esc(closer?.name||'Não atribuído')}</strong>${sdr?`<div class="small">SDR: ${esc(sdr.name)}</div>`:''}`;
    const actionsHtml=`<div class="demo-table-actions">${demoIcon('preview','Visualizar agendamento',`openLead360Modal('${id}')`)}${!isDemoTerminal(d)&&!d.is_completed&&d.first_scheduled_date?demoIcon('calendar','Reagendar',`openRescheduleModal('${id}')`):''}${demoNextActions(d)}${!isDemoTerminal(d)?demoIcon('loss','Marcar oportunidade perdida',`openLossModal('${id}')`)+demoIcon('edit','Editar agendamento',`openManualDemoModal('${id}')`):''}${canManage()&&!d.is_completed&&['agendado','aguardando_reagendamento'].includes(d.status)?demoIcon('delete','Excluir agendamento',`openArchiveDemo('${id}')`):''}</div>`;
    return [leadHtml,companyHtml,esc(formatDemoDateTime(d.current_scheduled_date)),responsible,`<span class="demo-status-pill" style="color:${status.color};background:${status.bg}">${esc(statusText)}</span>`,actionsHtml];
  });
  return `<section class="panel demo-schedule-table">${table(['Lead','Empresa','Data do agendamento','Responsável','Status','Ações'],rows)}</section>`;
}

// Sub-aba: Painel de Comissões Comerciais CRM
function renderDemosCommissionsTab(commissions, demos, leadsMap) {
  const isManager = canManage('Demonstrações');
  const u = user();

  const totalSdr = commissions.reduce((sum, c) => sum + Number(c.sdr_commission_amount || 0), 0);
  const totalCloser = commissions.reduce((sum, c) => sum + Number(c.closer_commission_amount || 0), 0);
  const totalBoth = totalSdr + totalCloser;

  const totalPaid = commissions.filter(c => c.status_payment === 'pago')
    .reduce((sum, c) => sum + Number(c.sdr_commission_amount || 0) + Number(c.closer_commission_amount || 0), 0);

  const totalPending = commissions.filter(c => c.status_payment === 'pendente')
    .reduce((sum, c) => sum + Number(c.sdr_commission_amount || 0) + Number(c.closer_commission_amount || 0), 0);

  const summary = metric([
    ['Total de Comissões', money(totalBoth), `${commissions.length} vendas fechadas`],
    ['Comissões Closer', money(totalCloser), 'Vendedores fechadores'],
    ['Comissões SDR', money(totalSdr), 'Pré-vendas e agendamento'],
    ['Pendente', money(totalPending), 'Aguardando aprovação'],
    ['Pago', money(totalPaid), 'Baixa realizada']
  ]);

  if (!commissions.length) {
    return summary + `<section class="panel empty">
      <h2>Nenhuma comissão comercial fechada no período</h2>
      <p>As comissões são apuradas automaticamente quando uma demonstração é marcada como Fechada (Venda ganha).</p>
    </section>`;
  }

  const rows = commissions.map(c => {
    const demo = demos.find(d => d.id === c.demonstration_id) || {};
    const lead = leadsMap.get(demo.lead_id) || {};
    const sdr = state.users.find(u => u.id === demo.sdr_id);
    const closer = state.users.find(u => u.id === demo.closer_id);
    const payCfg = demoPaymentStatusLabels[c.status_payment] || { label: c.status_payment, color: '#374151', bg: '#f3f4f6' };

    const statusBadge = `
      <span style="display:inline-block;padding:4px 8px;border-radius:5px;font-size:11px;font-weight:600;color:${payCfg.color};background:${payCfg.bg};">
        ${payCfg.label}
      </span>
    `;

    // Ações de pagamento para gestor
    let actionsHtml = '—';
    if (isManager) {
      if (c.status_payment === 'pendente') {
        actionsHtml = `
          <button type="button" class="btn" onclick="changeDemoPaymentStatus('${esc(c.id)}', 'aprovado')" style="padding:4px 8px;font-size:11px;background:#1d4ed8;">
            Aprovar
          </button>
        `;
      } else if (c.status_payment === 'aprovado') {
        actionsHtml = `
          <button type="button" class="btn" onclick="changeDemoPaymentStatus('${esc(c.id)}', 'pago')" style="padding:4px 8px;font-size:11px;background:#15803d;">
            Marcar Pago
          </button>
        `;
      } else if (c.status_payment === 'pago') {
        actionsHtml = `
          <button type="button" class="btn secondary" onclick="changeDemoPaymentStatus('${esc(c.id)}', 'pendente')" style="padding:4px 8px;font-size:11px;">
            Desfazer
          </button>
        `;
      }
    }

    return [
      `<strong>${esc(lead.company_name || 'Lead sem nome')}</strong><div class="small">${esc(companyName(demo.company_id))}</div>`,
      formatDemoDate(c.closed_date),
      `<div>MRR: ${money(c.deal_value_mrr)}</div><div class="small">Setup: ${money(c.deal_value_setup)}</div>`,
      `<strong>${money(c.sdr_commission_amount)}</strong><div class="small">${esc(sdr?.name || 'SDR não atribuído')}</div>`,
      `<strong>${money(c.closer_commission_amount)}</strong><div class="small">${esc(closer?.name || 'Closer não atribuído')}</div>`,
      `<strong>${money(Number(c.sdr_commission_amount || 0) + Number(c.closer_commission_amount || 0))}</strong>`,
      statusBadge,
      actionsHtml
    ];
  });

  return summary + `
    <section class="panel" style="overflow-x:auto;">
      ${table([
        'Empresa / Lead',
        'Data Fechamento',
        'Valores do Negócio',
        'Comissão SDR',
        'Comissão Closer',
        'Total Comissão',
        'Status Pagamento',
        'Ações'
      ], rows)}
    </section>
  `;
}

// Alternar comparecimento (Show Rate)
function demoNextActions(d,detail=false){if(isDemoTerminal(d))return '';const id=actionId(d.id);if(!d.is_completed)return demoIcon('check','Confirmar comparecimento',`recordDemoAttendance('${id}',true,${detail})`)+demoIcon('absence','Registrar no-show',`recordDemoAttendance('${id}',false,${detail})`);return accessibleModules().includes('Propostas')?demoIcon('files','Emitir proposta',`confirmDemoProposal('${id}')`):'';}
async function recordDemoAttendance(demoId, attended, detail=false) {
  if(!attended){const demo=demosData.demos.find(d=>d.id===demoId);if(!demo)return;try{await loadDemoCategories(demo.company_id);const rules=demoCategoryCache.get(demo.company_id)?.rules||{};show(`<h2>Registrar no-show</h2><form id="noShowForm">${select('reasonCategory','Motivo',demoCategoryOptions(demo.company_id,'no_show'),'')}${field('reason','Observação','','text',rules.requireNoShowReason?'placeholder="Informe um motivo ou observação"':'')}<p class="small">${rules.requireNoShowReason?'Motivo obrigatório.':''}</p>${actions()}</form>`,async f=>{const category=f.get('reasonCategory'),note=f.get('reason');await callDemosApi('demo-status-update',{operational:true,demoId,status:'aguardando_reagendamento',isCompleted:false,reasonCategory:category,noShowReason:[category,note].filter(Boolean).join(': ')});document.getElementById('modal').close();await fetchDemos(true);render();toast('No-show registrado.');if(detail)await openLead360Modal(demoId);});}catch(e){toast(e.message);}return;}
  try {
    await callDemosApi('demo-status-update', {
      operational:true,
      demoId,
      status: attended ? 'realizado' : 'aguardando_reagendamento',
      isCompleted: attended
    });
    toast(attended ? 'Comparecimento confirmado. Agora você pode criar a proposta.' : 'No-show registrado. Reagende a reunião quando possível.');
    await fetchDemos(true);
    render();
    if(detail)await openLead360Modal(demoId);
  } catch (err) {
    toast(err.message);
  }
}

// Alterar Status de Pagamento da Comissão
async function changeDemoPaymentStatus(commissionId, statusPayment) {
  try {
    await callDemosApi('demo-commission-status', { commissionId, statusPayment });
    toast(`Status alterado para ${demoPaymentStatusLabels[statusPayment]?.label || statusPayment}.`);
    await fetchDemos(true);
    render();
  } catch (err) {
    toast(err.message);
  }
}

// Modal: Nova Demonstração / Edição Manual
async function openManualDemoModal(demoId = null) {
  const isNew = !demoId;
  const demo = isNew ? null : (demosData.demos.find(d => d.id === demoId) || null);
  if(isDemoTerminal(demo)) return toast('Oportunidade encerrada; histórico preservado.');
  const lead = demo ? (demosData.leads.find(l => l.id === demo.lead_id) || {}) : {};

  const companies = allowed();
  if (!companies.length) return toast('Nenhuma empresa autorizada.');
  const initialCompany = demo?.company_id || (company === 'all' ? companies[0].id : company);
  try{await loadDemoCategories(initialCompany);}catch(e){return toast(e.message);}

  const usersList = demoCompanyUsers(initialCompany,[demo?.sdr_id,demo?.closer_id]);
  const curUser = user();

  const schedule=demoScheduleFields(demo?demo.current_scheduled_date:new Date(Date.now()+24*3600*1000),true);
  const details=demo?.schedule_details||{},rules=demoCategoryCache.get(initialCompany)?.rules||{};

  show(`
    <h2>${isNew ? 'Novo agendamento de demonstração' : 'Editar demonstração'}</h2>
    <p>Cadastre os dados do lead, responsáveis e data do agendamento comercial.</p>
    <form id="demoForm">
      <div class="demo-manual-grid" style="margin-top:16px;">
        ${select('demoCompany', 'Empresa', companies.filter(c=>isNew||c.id===initialCompany).map(c => [c.id, c.name]), initialCompany)}
        ${field('demoCompanyName', 'Nome da Empresa / Razão Social', lead.company_name || '', 'text', 'required placeholder="Ex: Alfa Locações"')}
        ${field('demoCnpj','CNPJ da empresa',lead.cnpj||'','text','maxlength="40"')}
        ${field('demoContactName', 'Nome do Contato', lead.contact_name || '', 'text', 'placeholder="Ex: João Silva"')}
        ${field('demoPhone', 'Telefone / WhatsApp', formatDemoPhone(lead.phone), 'tel', 'placeholder="(15) 98110-3332" inputmode="tel"')}
        ${field('demoEmail', 'E-mail do Lead', lead.email || '', 'email', 'placeholder="contato@empresa.com"')}
        ${select('demoRole','Cargo do contato',demoCategoryOptions(initialCompany,'role',lead.contact_role),lead.contact_role||'')}
        ${select('demoSegment','Segmento de atuação',demoCategoryOptions(initialCompany,'segment',lead.segment),lead.segment||'')}
        ${select('demoSdr', 'SDR (Pré-vendas)', [['', 'Nenhum / Não atribuído'], ...usersList.map(u => [u.id, u.name])], demo?.sdr_id || '')}
        ${select('demoCloser', 'Closer (Vendedor)', [['','Não atribuído'],...usersList.map(u => [u.id, u.name])], demo?.closer_id ?? (isNew?curUser?.id:''))}
        ${field('demoDate', 'Data do agendamento', schedule.date, 'date', isNew?'required':'readonly')}
        ${field('demoTime', 'Horário do agendamento', schedule.time, 'time', (isNew?'required':'readonly')+' lang="pt-BR" step="60"')}
        ${field('demoDuration','Duração prevista (minutos)',details.duration||rules.duration||30,'number','required min="5" max="480"')}
        ${select('demoMeetingType','Tipo de reunião',demoCategoryOptions(initialCompany,'meeting_type',details.meeting_type),details.meeting_type||'')}
        ${select('demoOrigin','Origem do lead',demoCategoryOptions(initialCompany,'origin',details.origin),details.origin||'')}
        ${select('demoChannel','Canal da reunião',demoCategoryOptions(initialCompany,'channel',details.channel),details.channel||'')}
        ${field('demoMeetingLink','Link da reunião',details.meeting_link||'','url')}
        ${select('demoPriority','Prioridade',[['low','Baixa'],['normal','Normal'],['high','Alta']],details.priority||'normal')}
        ${field('demoNextAction','Próxima ação',details.next_action||'')}
        ${field('demoTimezone','Fuso horário','Brasília (UTC−03:00)','text','readonly')}
        ${field('demoScheduledBy','Agendado por',Object.prototype.hasOwnProperty.call(details,'scheduled_by_name')?(details.scheduled_by_name||''):state.users.find(u=>u.id===details.scheduled_by)?.name||(isNew?curUser.name:''),'text','maxlength="160" placeholder="Nome de quem agendou"')}
      </div>
      <p class="small">Status automático: <strong>${esc(demo?demo.status==='agendado'&&demo.reschedule_count>0?'Reagendado':demoStatusLabels[demo.status]?.label||demo.status:'Agendado')}</strong>. ${isNew?'Após salvar, estarão disponíveis as ações de comparecimento e reagendamento.':'Use a ação Reagendar para alterar a data e preservar o histórico.'}</p>
      ${demo?`<details><summary>Comparecimento e histórico de agendamento</summary><div class="demo360-cycle"><div>Primeiro agendamento<br><strong>${esc(formatDemoDateTime(demo.first_scheduled_date))}</strong></div><div>Realização<br><strong>${esc(formatDemoDateTime(demo.completed_date))}</strong></div><div>Remarcações<br><strong>${demo.reschedule_count||0}</strong></div></div><p class="small">${demo.is_completed?'Comparecimento confirmado':demo.status==='aguardando_reagendamento'?'No-show registrado':'Comparecimento pendente'}</p>${demosData.reschedules.filter(r=>r.demonstration_id===demo.id).map(r=>`<p class="small">${esc(formatDemoDateTime(r.previous_date))} → ${esc(formatDemoDateTime(r.new_date))} · ${esc(r.reason||'')}</p>`).join('')}</details>`:''}
      <div class="field" style="margin-top:14px;">
        <label>Observações / Contexto da Oportunidade</label>
        <textarea name="demoNotes" rows="2" style="width:100%;padding:8px;border:1px solid #dbe3dc;border-radius:6px;">${esc(demo?.notes || '')}</textarea>
      </div>
      ${actions()}
    </form>
  `, async (formData) => {
    try {
      const companyId = formData.get('demoCompany');
      const companyName = formData.get('demoCompanyName')?.trim();
      const contactName = formData.get('demoContactName')?.trim();
      const phone = isNew||formData.get('demoPhone')!==formatDemoPhone(lead.phone)?demoPhoneDigits(formData.get('demoPhone')):lead.phone||'';
      const email = formData.get('demoEmail')?.trim();
      const segment = formData.get('demoSegment')?.trim();
      const contactRole = formData.get('demoRole')?.trim();
      const sdrId = !isNew&&!canManage()?demo?.sdr_id??null:formData.get('demoSdr') || null;
      const closerId = !isNew&&!canManage()?demo?.closer_id??null:formData.get('demoCloser') || null;
      const scheduledDate = formData.get('demoDate');
      const scheduledTime = formData.get('demoTime');
      const notes = formData.get('demoNotes')?.trim();

      if (!companyName) throw Error('Informe o nome da empresa.');
      if (isNew&&(!scheduledDate||!scheduledTime)) throw Error('Selecione a data e o horário do agendamento.');
      if(phone&&phone!==lead.phone&&![10,11].includes(demoPhoneDigits(phone).length))throw Error('Informe um telefone com DDD e 10 ou 11 dígitos.');

      const scheduledIso = isNew?demoScheduleIso(scheduledDate,scheduledTime,true):demo?.current_scheduled_date??null;

      const saved = await callDemosApi('demo-save', {
        scheduleOnly:true,
        demo: {
          id: demo?.id || null,
          company_id: companyId,
          lead_id: demo?.lead_id || null,
          company_name: companyName,
          cnpj:String(formData.get('demoCnpj')||'').trim(),
          contact_name: contactName,
          phone,
          email,
          segment,
          contact_role:contactRole,
          sdr_id: sdrId,
          closer_id: closerId,
          current_scheduled_date: scheduledIso,
          schedule_details:{duration:Number(formData.get('demoDuration')),meeting_type:String(formData.get('demoMeetingType')||''),origin:String(formData.get('demoOrigin')||''),channel:String(formData.get('demoChannel')||''),meeting_link:String(formData.get('demoMeetingLink')||''),priority:String(formData.get('demoPriority')||'normal'),next_action:String(formData.get('demoNextAction')||''),scheduled_by_name:String(formData.get('demoScheduledBy')||'').trim()},
          notes
        }
      });

      if (!saved?.saved || !saved.demo?.id || !saved.lead?.id) throw Error('O servidor não confirmou todos os dados. Atualize e tente novamente.');
      demosData.demos = [...demosData.demos.filter(d => d.id !== saved.demo.id), saved.demo];
      demosData.leads = [...demosData.leads.filter(l => l.id !== saved.lead.id), saved.lead];
      document.getElementById('modal').close();
      toast('Demonstração salva com sucesso!');
      await fetchDemos(true);
      render();
    } catch (err) {
      toast(err.message);
    }
  });
  const companyField=document.getElementById('f_demoCompany');
  if(companyField){
    if(isNew)companyField.addEventListener('change',async()=>{
      const id=companyField.value,people=demoCompanyUsers(id);
      for(const name of ['demoSdr','demoCloser']){const field=document.getElementById('f_'+name),old=field.value;field.innerHTML=[['','Não atribuído'],...people.map(u=>[u.id,u.name])].map(([key,label])=>`<option value="${esc(key)}">${esc(label)}</option>`).join('');if(people.some(u=>u.id===old))field.value=old;}
      const submit=document.querySelector('#demoForm button[type=submit]');if(submit)submit.disabled=true;
      try{await loadDemoCategories(id);if(companyField.value!==id)return;for(const [name,kind] of [['demoSegment','segment'],['demoRole','role'],['demoMeetingType','meeting_type'],['demoOrigin','origin'],['demoChannel','channel']]){const el=document.getElementById('f_'+name);el.innerHTML=demoCategoryOptions(id,kind).map(([key,label])=>`<option value="${esc(key)}">${esc(label)}</option>`).join('');}document.getElementById('f_demoDuration').value=demoCategoryCache.get(id)?.rules?.duration||30;if(submit)submit.disabled=false;}catch(e){toast(e.message);}
    });
  }
  const phoneField=document.getElementById('f_demoPhone');if(phoneField)phoneField.addEventListener('input',()=>{phoneField.value=formatDemoPhone(phoneField.value);});
  if(!isNew&&!canManage())for(const name of ['demoSdr','demoCloser']){const field=document.getElementById('f_'+name);if(field)field.disabled=true;}
}

// Modal: Reagendamento de Demonstração
async function openRescheduleModal(demoId) {
  const demo = demosData.demos.find(d => d.id === demoId);
  if (!demo) return toast('Demonstração não encontrada.');
  if(isDemoTerminal(demo)||demo.is_completed) return toast('Demonstração concluída ou encerrada.');
  const lead = demosData.leads.find(l => l.id === demo.lead_id) || {};
  try{await loadDemoCategories(demo.company_id);}catch(e){return toast(e.message);}
  const rules=demoCategoryCache.get(demo.company_id)?.rules||{};

  show(`
    <h2>Reagendar demonstração</h2>
    <p><strong>${esc(lead.company_name || 'Lead')}</strong> · ${esc(lead.contact_name || '')}</p>
    <div class="notice">
      Data atual agendada: <strong>${formatDemoDateTime(demo.current_scheduled_date)}</strong><br>
      Esta demonstração já foi remarcada <strong>${demo.reschedule_count || 0}</strong> vez(es).
    </div>
    <form id="rescheduleForm">
      <div class="demo-reschedule-grid">
        ${field('newDate','Nova data da demonstração','','date','required')}
        ${field('newTime','Novo horário da demonstração','','time','required lang="pt-BR" step="60"')}
      </div>
      <div class="field" style="margin:16px 0;">
        ${select('reasonCategory','Motivo da remarcação',demoCategoryOptions(demo.company_id,'reschedule'),'')}
        <textarea name="reason" rows="3" placeholder="Observação sobre a remarcação" style="width:100%;padding:10px;border:1px solid #dbe3dc;border-radius:6px;"></textarea>
      </div>
      ${actions()}
    </form>
  `, async (formData) => {
    try {
      const newDateVal = formData.get('newDate');
      const newTimeVal = formData.get('newTime');
      const category=formData.get('reasonCategory'),reasonVal=[category,formData.get('reason')?.trim()].filter(Boolean).join(': ');

      if (!newDateVal||!newTimeVal) throw Error('Selecione a nova data e horário.');
      if (rules.requireRescheduleReason&&!reasonVal) throw Error('Descreva o motivo da remarcação.');

      const newDateIso = demoScheduleIso(newDateVal,newTimeVal,true);

      await callDemosApi('demo-reschedule', {
        operational:true,reasonCategory:category,
        demoId,
        newDate: newDateIso,
        reason: reasonVal
      });

      document.getElementById('modal').close();
      toast('Demonstração reagendada e histórico gravado!');
      await fetchDemos(true);
      render();
    } catch (err) {
      toast(err.message);
    }
  });
}

// Modal: Histórico de Remarcações
function openRescheduleHistoryModal(demoId) {
  const demo = demosData.demos.find(d => d.id === demoId);
  if (!demo) return toast('Demonstração não encontrada.');
  const lead = demosData.leads.find(l => l.id === demo.lead_id) || {};

  const logs = demosData.reschedules.filter(r => r.demonstration_id === demoId);

  const content = logs.length ? `
    <div style="display:flex;flex-direction:column;gap:12px;margin:20px 0;max-height:60vh;overflow-y:auto;">
      ${logs.map((log, idx) => {
        const actor = state.users.find(u => u.id === log.actor_id);
        return `
          <div style="background:#f9fafb;border:1px solid #e5e7eb;border-radius:8px;padding:14px;">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
              <span style="font-weight:600;font-size:12px;color:#b45309;">Remarcação #${logs.length - idx}</span>
              <span class="small">${formatDemoDateTime(log.created_at)}</span>
            </div>
            <div style="font-size:12px;margin-bottom:4px;">
              De: <strong>${formatDemoDateTime(log.previous_date)}</strong> ➔ Para: <strong>${formatDemoDateTime(log.new_date)}</strong>
            </div>
            <div style="font-size:12px;color:#374151;margin-top:6px;background:white;padding:8px;border-radius:6px;border:1px solid #edf0ed;">
              <em>"${esc(log.reason || 'Sem motivo registrado')}"</em>
            </div>
            ${actor ? `<div class="small" style="margin-top:6px;color:var(--muted);">Registrado por: ${esc(actor.name)}</div>` : ''}
          </div>
        `;
      }).join('')}
    </div>
  ` : `<div class="notice">Nenhuma remarcação registrada para esta oportunidade. A data permanece a original (${formatDemoDateTime(demo.first_scheduled_date)}).</div>`;

  show(`
    <h2>Histórico de remarcações</h2>
    <p><strong>${esc(lead.company_name || 'Lead')}</strong> · ${esc(lead.contact_name || '')}</p>
    ${content}
    <div class="actions">
      <button type="button" class="btn" onclick="document.getElementById('modal').close()">Fechar</button>
    </div>
  `, () => {});
}

// Modal: Ficha 360° da Oportunidade e do Lead
async function openLead360Modal(demoId) {
  const demo = demosData.demos.find(d => d.id === demoId);
  if (!demo) return toast('Demonstração não encontrada.');
  const lead = demosData.leads.find(l => l.id === demo.lead_id) || {};
  const sdr = state.users.find(u => u.id === demo.sdr_id);
  const closer = state.users.find(u => u.id === demo.closer_id);
  const statusCfg = demoStatusLabels[demo.status] || { label: demo.status, color: '#374151', bg: '#f3f4f6' };

  const rawPhone = String(lead.phone || '').trim();
  const cleanPhone = rawPhone.replace(/\D/g, '');
  const waLink = cleanPhone ? `https://wa.me/${demoWhatsApp(rawPhone)}` : null;

  if(typeof fetchTeams==='function')await fetchTeams(true);
  const linkedTeams=demoTeamNames(demo);
  const usersList = demoCompanyUsers(demo.company_id,[demo.sdr_id,demo.closer_id]);
  const sdrOptions = usersList.map(u => `<option value="${esc(u.id)}" ${demo.sdr_id === u.id ? 'selected' : ''}>${esc(u.name)} (${esc(u.role)})</option>`).join('');
  const closerOptions = usersList.map(u => `<option value="${esc(u.id)}" ${demo.closer_id === u.id ? 'selected' : ''}>${esc(u.name)} (${esc(u.role)})</option>`).join('');

  // Histórico de remarcações desta demo
  const reschedules = (demosData.reschedules || []).filter(r => r.demonstration_id === demoId);

  const resHtml = reschedules.length ? `
    <div style="display:flex;flex-direction:column;gap:8px;max-height:180px;overflow-y:auto;margin-top:8px;">
      ${reschedules.map((r, idx) => `
        <div style="background:#f9fafb;border:1px solid #e5e7eb;border-radius:6px;padding:10px 12px;font-size:12px;">
          <div style="display:flex;justify-content:space-between;color:#b45309;font-weight:600;margin-bottom:3px;">
            <span>Remarcação #${reschedules.length - idx}</span>
            <span class="small">${formatDemoDateTime(r.created_at)}</span>
          </div>
          <div>De: <strong>${formatDemoDateTime(r.previous_date)}</strong> ➔ Para: <strong>${formatDemoDateTime(r.new_date)}</strong></div>
          ${r.reason ? `<div style="margin-top:4px;color:#4b5563;"><em>"${esc(r.reason)}"</em></div>` : ''}
        </div>
      `).join('')}
    </div>
  ` : `<p class="small" style="color:var(--muted);margin-top:4px;">Nenhuma remarcação registrada. Data permanece a original.</p>`;

  const editable=canManage()&&!isDemoTerminal(demo);
  const modal=document.getElementById('modal');
  modal.classList.remove('sale-portal','settings-modal','contract-editor-wide','cancellation-modal');
  modal.innerHTML=`
    <div id="demo360Header" style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:12px;gap:12px;">
      <div>
        <span class="eyebrow">${esc(companyName(demo.company_id))}</span>
        <h2 style="font-size:22px;margin:3px 0 6px;">${esc(lead.company_name || 'Lead sem nome')}</h2>
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
          <span style="display:inline-block;padding:3px 8px;border-radius:5px;font-size:11px;font-weight:600;color:${statusCfg.color};background:${statusCfg.bg};">${esc(demo.status==='agendado'&&demo.reschedule_count>0?'Reagendado':statusCfg.label)}</span>
          <span style="font-size:11px;color:var(--muted);">${demo.is_completed ? '✓ Comparecimento confirmado' : demo.status==='aguardando_reagendamento'?'No-show registrado':'Aguardando comparecimento'}</span>
          ${demo.crm_deal_id ? `<span style="font-size:11px;color:#6b7280;background:#f3f4f6;padding:2px 6px;border-radius:4px;">Deal CRM #${esc(demo.crm_deal_id)}</span>` : ''}
        </div>
      </div>
      <button type="button" class="btn secondary" onclick="document.getElementById('modal').close()" aria-label="Fechar ficha">×</button>
    </div>

    <div class="demo360-top">
      <!-- Bloco 1: Contato e Lead -->
      <section style="background:#fcfdfc;border:1px solid #e2e8e3;border-radius:8px;padding:16px;">
        <h3 style="font-size:13px;text-transform:uppercase;letter-spacing:.6px;color:var(--muted);margin:0 0 10px;">Contato do Lead</h3>
        <p style="margin:4px 0;font-size:14px;font-weight:600;">👤 ${esc(lead.contact_name || 'Não informado')}</p>
        <p style="margin:4px 0;font-size:12px;color:var(--muted);">Segmento: <strong>${esc(lead.segment || 'Geral')}</strong></p>
        <p class="small">Cargo: <strong>${esc(lead.contact_role||'Não informado')}</strong></p>
        <div style="margin:10px 0 6px;display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
          ${waLink ? `<a href="${waLink}" target="_blank" rel="noopener" class="btn" style="background:#15803d;padding:6px 12px;font-size:12px;text-decoration:none;display:inline-flex;align-items:center;gap:6px;">💬 WhatsApp ↗</a>` : ''}
          ${rawPhone ? `<a href="tel:${esc(cleanPhone)}" class="btn secondary" style="padding:6px 12px;font-size:12px;text-decoration:none;">📞 ${esc(formatDemoPhone(rawPhone))}</a>` : ''}
        </div>
        ${lead.email ? `<p style="margin:8px 0 0;font-size:12px;">✉️ <a href="mailto:${esc(lead.email)}" style="color:var(--green);">${esc(lead.email)}</a></p>` : ''}
      </section>

      <!-- Bloco 2: Equipe e Transferência -->
      <section style="background:#fcfdfc;border:1px solid #e2e8e3;border-radius:8px;padding:16px;">
        <h3 style="font-size:13px;text-transform:uppercase;letter-spacing:.6px;color:var(--muted);margin:0 0 10px;">Equipe Responsável</h3>
        <p class="small">Times comerciais atuais: ${linkedTeams===null?'Indisponível':esc(linkedTeams.join(', ')||'Sem time identificado')}</p>
        ${editable?`<form id="assignTeamForm" onsubmit="saveLeadAssignment(event, '${esc(demo.id)}')">
          <div class="field" style="margin-bottom:10px;">
            <label style="font-size:11px;">Closer (Vendedor Responsável)</label>
            <select id="f_assignCloser" style="width:100%;font-size:12px;">
              <option value="">Não atribuído</option>
              ${closerOptions}
            </select>
          </div>
          <div class="field" style="margin-bottom:12px;">
            <label style="font-size:11px;">SDR (Pré-vendas)</label>
            <select id="f_assignSdr" style="width:100%;font-size:12px;">
              <option value="">Não atribuído</option>
              ${sdrOptions}
            </select>
          </div>
          <button type="submit" class="btn secondary">Salvar responsáveis</button>
        </form>`:`<p class="small">Closer: ${esc(closer?.name||'Não atribuído')} · SDR: ${esc(sdr?.name||'Não atribuído')}</p>`}
      </section>
    </div>

    <!-- Bloco 3: Agendamentos e Histórico -->
    <section style="background:#fcfdfc;border:1px solid #e2e8e3;border-radius:8px;padding:16px;margin-bottom:16px;">
      <div style="display:flex;justify-content:space-between;align-items:center;">
        <h3 style="font-size:13px;text-transform:uppercase;letter-spacing:.6px;color:var(--muted);margin:0;">Ciclo de Agendamento</h3>
        <span class="small" style="font-weight:600;">Remarcações: ${demo.reschedule_count || 0}</span>
      </div>
      <div class="demo360-cycle">
        <div style="background:white;border:1px solid #e5e7eb;padding:10px;border-radius:6px;">
          <div class="small" style="color:var(--muted);">1º Agendamento</div>
          <div style="font-weight:600;font-size:12px;">${formatDemoDateTime(demo.first_scheduled_date)}</div>
        </div>
        <div style="background:white;border:1px solid #e5e7eb;padding:10px;border-radius:6px;">
          <div class="small" style="color:var(--muted);">Data Agendada Atual</div>
          <div style="font-weight:600;font-size:12px;color:var(--navy);">${formatDemoDateTime(demo.current_scheduled_date)}</div>
        </div>
        <div style="background:white;border:1px solid #e5e7eb;padding:10px;border-radius:6px;">
          <div class="small" style="color:var(--muted);">Data Realizada (SLA)</div>
          <div style="font-weight:600;font-size:12px;color:${demo.completed_date ? '#15803d' : 'var(--muted)'};">
            ${demo.completed_date ? `${formatDemoDateTime(demo.completed_date)} (${demo.cycle_days || 0}d)` : 'Ainda não realizada'}
          </div>
        </div>
      </div>
      <details style="font-size:12px;margin-top:8px;">
        <summary style="cursor:pointer;color:var(--green);font-weight:600;">Ver histórico detalhado de remarcações (${reschedules.length})</summary>
        ${resHtml}
      </details>
    </section>

    <section style="background:#fcfdfc;border:1px solid #e2e8e3;border-radius:8px;padding:16px;margin-bottom:16px;">
      <h3>Contexto do agendamento</h3>
      <p class="small">Agendado por: <strong>${esc(Object.prototype.hasOwnProperty.call(demo.schedule_details||{},'scheduled_by_name')?(demo.schedule_details.scheduled_by_name||'Não informado'):state.users.find(u=>u.id===demo.schedule_details?.scheduled_by)?.name||'Não informado')}</strong></p>
      ${demo.schedule_details?`<div class="demo360-cycle"><div>Tipo de reunião<br><strong>${esc(demo.schedule_details.meeting_type||'Não informado')}</strong></div><div>Origem<br><strong>${esc(demo.schedule_details.origin||'Não informado')}</strong></div><div>Canal<br><strong>${esc(demo.schedule_details.channel||'Não informado')}</strong></div><div>Duração<br><strong>${esc(demo.schedule_details.duration||30)} min</strong></div><div>Prioridade<br><strong>${esc(({low:'Baixa',normal:'Normal',high:'Alta'})[demo.schedule_details.priority]||'Normal')}</strong></div><div>Próxima ação<br><strong>${esc(demo.schedule_details.next_action||'—')}</strong></div></div>${demo.schedule_details.meeting_link&&/^https?:\/\//i.test(demo.schedule_details.meeting_link)?`<p><a href="${esc(demo.schedule_details.meeting_link)}" target="_blank" rel="noopener noreferrer">Abrir link da reunião ↗</a></p>`:''}${(demo.schedule_details.no_show_history||[]).map(n=>`<p class="small">No-show · ${esc(formatDemoDateTime(n.at))} · ${esc(n.note||n.category||'Sem motivo')}</p>`).join('')}`:''}
      <p class="small">Cadastro: ${esc(formatDemoDateTime(demo.created_at))}</p>
      <p style="white-space:pre-wrap;overflow-wrap:anywhere">${esc(demo.notes||'Nenhuma observação registrada.')}</p>
      ${demo.loss_reason?`<p><strong>Motivo da perda:</strong> ${esc(demo.loss_reason)}</p>`:''}
    </section>
    <!-- Rodapé de Ações Rápidas -->
    <div class="demo360-footer">
      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
        ${!isDemoTerminal(demo)&&!demo.is_completed&&demo.first_scheduled_date?`<button type="button" class="btn secondary" onclick="document.getElementById('modal').close();openRescheduleModal('${esc(demo.id)}')">
          🗓️ Reagendar
        </button>`:''}
        ${demoNextActions(demo,true)}
        ${demo.is_completed&&!isDemoTerminal(demo)?`<button class="btn secondary" type="button" onclick="setDemoNegotiation('${actionId(demo.id)}','demo_follow_up')">Follow-up</button>${accessibleModules().includes('Propostas')?btn(demo.status==='trial'?'Acompanhar Trial':'Avançar pela proposta',`openDemoProposals('${actionId(demo.id)}')`,true):''}`:''}
        ${demo.status !== 'perdido' && demo.status !== 'fechado' ? `
          <button type="button" class="btn secondary" onclick="document.getElementById('modal').close();openLossModal('${esc(demo.id)}')" style="color:#dc2626;border-color:#fca5a5;">
            👎 Perdido
          </button>
        ` : ''}
      </div>
      <button type="button" class="btn secondary" onclick="document.getElementById('modal').close()">
        Fechar
      </button>
    </div>
  `;
  if(!modal.open)modal.showModal();
  modal.scrollTop=0;
}

async function saveLeadAssignment(e, demoId) {
  e.preventDefault();
  const closerId = document.getElementById('f_assignCloser').value || null;
  const sdrId = document.getElementById('f_assignSdr').value || null;

  try {
    await callDemosApi('demo-assign', { demoId, closerId, sdrId, operational:true });
    toast('Equipe responsável atualizada!');
    await fetchDemos(true);
    openLead360Modal(demoId);
  } catch (err) {
    toast(err.message);
  }
}
async function setDemoNegotiation(demoId,status){try{await callDemosApi('demo-status-update',{demoId,status,isCompleted:true});await fetchDemos(true);render();await openLead360Modal(demoId);toast('Andamento comercial atualizado.');}catch(e){toast(e.message);}}

// Recalcular comissões com base nas regras do time e produto selecionado
function openCloseSaleModal(demoId){return openLead360Modal(demoId);}

// Registrar perda da oportunidade sem alterar o histórico financeiro.
async function openLossModal(demoId) {
  const demo = demosData.demos.find(d => d.id === demoId);
  if (!demo) return toast('Demonstração não encontrada.');
  if(isDemoTerminal(demo)) return toast('Oportunidade encerrada; histórico preservado.');
  const lead = demosData.leads.find(l => l.id === demo.lead_id) || {};
  try{await loadDemoCategories(demo.company_id);}catch(e){return toast(e.message);}

  show(`
    <h2>Marcar oportunidade como perdida</h2>
    <p><strong>${esc(lead.company_name || 'Lead')}</strong> · ${esc(lead.contact_name || '')}</p>
    <form id="lossForm">
      <div class="field" style="margin:16px 0;">
        ${select('lossReasonCategory','Motivo da perda / descarte',demoCategoryOptions(demo.company_id,'loss'),'')}
        <textarea name="lossNotes" rows="3" placeholder="Detalhes adicionais sobre o descarte..." style="width:100%;padding:10px;border:1px solid #dbe3dc;border-radius:6px;"></textarea>
      </div>
      ${actions()}
    </form>
  `, async (formData) => {
    try {
      const category = formData.get('lossReasonCategory');
      const notes = formData.get('lossNotes')?.trim();
      const lossReason = [category,notes].filter(Boolean).join(': ');

      await callDemosApi('demo-status-update', {
        operational:true,reasonCategory:category,
        demoId,
        status: 'perdido',
        isCompleted: false,
        lossReason
      });

      document.getElementById('modal').close();
      toast('Oportunidade marcada como perdida.');
      await fetchDemos(true);
      render();
    } catch (err) {
      toast(err.message);
    }
  });
}


function openArchiveDemo(id) {
  const demo = demosData.demos.find(d => d.id === id);
  if (!demo || !canManage()) return;
  const lead = demosData.leads.find(l => l.id === demo.lead_id);
  show(`<h2>Excluir agendamento</h2><p>Remover o agendamento de <strong>${esc(lead?.company_name || 'Lead')}</strong> da lista? O cadastro do lead e o histórico serão preservados.</p><form>${actions().replace('Salvar','Excluir agendamento')}</form>`, async () => {
    await callDemosApi('demo-archive', {demoId:id});
    document.getElementById('modal').close();
    await fetchDemos(true);
    render();
    toast('Agendamento excluído.');
  });
}

function setDemoDashboardFilter(key, value) {
  if (!Object.prototype.hasOwnProperty.call(demoDashboardFilter, key)) return;
  demoDashboardFilter[key] = value;
  render();
}

function demoDashboardDay(iso) {
  if (!iso || !Number.isFinite(Date.parse(iso))) return '';
  return new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(iso));
}

function demoDashboardMetrics(rows,commissions,isManager,userId,now=Date.now()){
  const attended=rows.filter(d=>d.is_completed===true).length;
  const eligible=rows.filter(d=>d.is_completed===true||!!d.current_scheduled_date&&Number.isFinite(Date.parse(d.current_scheduled_date))&&Date.parse(d.current_scheduled_date)<=now).length;
  const rem=rows.reduce((n,d)=>n+Number(d.reschedule_count||0),0);
  const cycles=rows.filter(d=>d.is_completed===true&&d.cycle_days!=null&&Number.isFinite(Number(d.cycle_days))&&Number(d.cycle_days)>=0).map(d=>Number(d.cycle_days));
  const active=rows.filter(d=>!isDemoTerminal(d));
  const won=rows.filter(d=>d.status==='fechado').length,lost=rows.filter(d=>d.status==='perdido').length;
  const mrr=active.reduce((n,d)=>n+Number(d.deal_value_mrr||0),0),setup=active.reduce((n,d)=>n+Number(d.deal_value_setup||0),0);
  const rowMap=new Map(rows.map(d=>[d.id,d]));let sdr=0,closer=0;
  for(const c of commissions){const d=rowMap.get(c.demonstration_id);if(!d||c.status_payment==='cancelado')continue;if(isManager||d.sdr_id===userId)sdr+=Number(c.sdr_commission_amount||0);if(isManager||d.closer_id===userId)closer+=Number(c.closer_commission_amount||0);}
  return {attended,eligible,rate:eligible?Math.round(attended/eligible*100):null,rem,cycles,cycle:cycles.length?Math.round(cycles.reduce((n,d)=>n+d,0)/cycles.length):null,active,mrr,setup,won,lost,conversion:won+lost?Math.round(won/(won+lost)*100):null,sdr,closer};
}

let demoDashboardFiltersExpanded = false;
function renderDemoDashboard(demos, isManager, u) {
  const f = demoDashboardFilter;
  const ids = new Set(demos.flatMap(d => [d.sdr_id,d.closer_id]));
  const agents = state.users.filter(person => ids.has(person.id));
  const companies = state.companies.filter(c => canAccess(c.id) && (company === 'all' || c.id === company));
  const selectFilter = (key, label, options) => `<label>${label}<select onchange="setDemoDashboardFilter('${key}',this.value)"><option value="all">Todos</option>${options.map(x => `<option value="${esc(x.id)}" ${f[key] === x.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>`;
  const dateFilter = (key, label) => `<label>${label}<input type="date" value="${esc(f[key])}" onchange="setDemoDashboardFilter('${key}',this.value)"></label>`;
  const rows = demos.filter(d => {
    const day = demoDashboardDay(d.current_scheduled_date);
    return (f.company === 'all' || f.company === d.company_id) &&
      (f.agent === 'all' || [d.sdr_id,d.closer_id].includes(f.agent)) &&
      ((!f.from && !f.to) || (day && (!f.from || day >= f.from) && (!f.to || day <= f.to)));
  });
  const total = rows.length;
  const {attended,eligible,rate,rem,cycles,cycle,mrr,setup,won,lost,conversion,sdr,closer}=demoDashboardMetrics(rows,demosData.commissions,isManager,u.id);
  const bars = (items, formatter = String) => {
    const max = Math.max(1,...items.map(x=>x[1]));
    return items.map(([label,value],i)=>`<div class="demo-chart-row"><span>${label}</span><strong>${formatter(value)}</strong><div class="demo-track"><i style="width:${Math.max(0,value/max*100)}%;background:${i%2?'#f472b6':'#67e8f9'}"></i></div></div>`).join('');
  };
  const card = (label,value,content) => `<section class="demo-chart"><h2>${label}</h2><strong class="demo-chart-value">${value}</strong>${content}</section>`;
  return `<style>
    .demo-dashboard-filters,.demo-dashboard-grid{display:grid;gap:14px;grid-template-columns:repeat(auto-fit,minmax(min(100%,220px),1fr))}
    #app .demo-dashboard-filter-panel{margin-block-end:20px}.demo-dashboard-filters{margin-bottom:16px}.demo-dashboard-filters label{display:grid;gap:6px;min-width:0}
    .demo-chart{background:#12242d;color:#f8fafc;border-radius:14px;padding:18px;min-width:0}.demo-chart h2{font-size:14px;color:#bae6fd}.demo-chart-value{display:block;font-size:26px;margin:8px 0 14px}
    .demo-chart-row{display:grid;grid-template-columns:1fr auto;gap:6px;margin:10px 0;font-size:12px}.demo-track{grid-column:1/-1;height:8px;border-radius:8px;background:#293b46;overflow:hidden}.demo-track i{display:block;height:100%;border-radius:8px;transform-origin:left;animation:demo-bar .5s ease-out both}
    .demo-ring{display:block;margin:0 auto;max-width:110px}.demo-ring circle:last-child{animation:demo-ring .55s ease-out both}
    @keyframes demo-bar{from{transform:scaleX(0)}}@keyframes demo-ring{from{stroke-dashoffset:100}}
    @media(prefers-reduced-motion:reduce){.demo-track i,.demo-ring circle:last-child{animation:none}}
    </style>${filterDisclosure('Filtros do painel',`<div class="demo-dashboard-filters">
    ${dateFilter('from','Reunião a partir de')}${dateFilter('to','Reunião até')}${selectFilter('agent','Agente (SDR ou vendedor)',agents)}${selectFilter('company','Empresa',companies)}
    </div><p class="small">Filtro pelo dia da reunião, horário de Brasília. Reuniões sem data aparecem quando não há filtro de período.</p>`,{open:demoDashboardFiltersExpanded,toggle:'demoDashboardFiltersExpanded=!this.parentElement.open',count:Number(!!f.from)+Number(!!f.to)+Number(f.agent!=='all')+Number(f.company!=='all')})}
    ${!total ? '<p role="status">Nenhuma demonstração para esses filtros.</p>' : `<div class="demo-dashboard-grid" aria-live="polite">
      ${card('Taxa de comparecimento',rate==null?'Sem dados':rate+'%',`<svg class="demo-ring" viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="40" fill="none" stroke="#293b46" stroke-width="10"/><circle cx="50" cy="50" r="40" pathLength="100" fill="none" stroke="#67e8f9" stroke-width="10" stroke-dasharray="100" stroke-dashoffset="${100-(rate??0)}" transform="rotate(-90 50 50)"/></svg><span>${attended} realizadas de ${eligible} reuniões realizadas ou já vencidas</span>`)}
      ${card('Média de remarcações',(rem/total).toLocaleString('pt-BR',{maximumFractionDigits:1}),bars([['Sem remarcações',rows.filter(d=>!d.reschedule_count).length],['Remarcadas',rows.filter(d=>d.reschedule_count>0).length]]))}
      ${card('Ciclo médio',cycles.length ? cycle+' dias' : 'Sem dados',bars([['Até 7 dias',cycles.filter(n=>n<=7).length],['Mais de 7 dias',cycles.filter(n=>n>7).length]]))}
      ${card('Conversão de oportunidades',conversion==null?'Sem dados':conversion+'%',bars([['Ganhas',won],['Perdidas',lost]]))}
      ${card('Comissões das oportunidades filtradas',money(sdr+closer),bars([['SDR',sdr],['Vendedor',closer]],money))}
    </div>`}`;
}
