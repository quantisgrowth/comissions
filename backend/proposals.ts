import './proposal-model.js';
import {billingPolicy,isDate,memberOf,recordEntityHistory,resolveCommercialRule,validateParticipants} from './domain.ts';
import {contractSnapshot,feeDueDate,quantisInvoiceBundle,linkQuantisInvoiceBundle} from './contract-terms.js';
import {handleTeams} from './teams.ts';
const Model=(globalThis as any).ProposalModel;
const DEFAULT_TENANT='00000000-0000-0000-0000-000000000001';
const proposalDay=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
function proposalSnapshot(data:any){const {workflow,...snapshot}=structuredClone(data);return snapshot;}
function proposalWorkflow(previous:any,p:any,action:string,note='',accepted:any=undefined){
 const at=new Date().toISOString(),old=previous?.data?.workflow||{},history=Array.isArray(old.history)?structuredClone(old.history):[],events=Array.isArray(old.events)?structuredClone(old.events):[];
 if(previous)history.push({version:previous.version,action,at,by:p.id,author:p.name||'Equipe comercial',snapshot:proposalSnapshot(previous.data),...(old.emailPreparation?{emailPreparation:structuredClone(old.emailPreparation)}:{})});
 events.push({action,at,by:p.id,author:p.name||'Equipe comercial',version:previous?previous.version+1:1,note});
 const result={history,events,...(old.acceptance?{acceptance:structuredClone(old.acceptance)}:{}),...(old.trial?{trial:structuredClone(old.trial)}:{}),...(old.contractPreparation?{contractPreparation:structuredClone(old.contractPreparation)}:{}),...(accepted?{acceptance:accepted}:{})};
 if(history.length>40||JSON.stringify(result).length>1000000)throw Error('Limite de histórico atingido; preserve esta proposta e duplique para uma nova negociação.');
 return result;
}
export function proposalAccess(p:any,companies:any[],company:string){const tenant=p.tenant_id||DEFAULT_TENANT;const manager=['Administrador','Gestor'].includes(p.role);if(!p.active||!(p.role==='Administrador'||(p.modules||(manager?['Propostas']:[])).includes('Propostas')))throw Error('Solicite ao administrador acesso ao módulo Propostas.');if(!companies.some(c=>c.id===company&&(c.tenant_id||DEFAULT_TENANT)===tenant)||!p.all_companies&&!(p.companies||[]).includes(company))throw Error('Empresa não autorizada.');return {tenant,manager};}
// The operational product owns name, price, setup, cadence and availability.
// Legacy IDs and descriptive proposal content remain intact; no stored proposal is rewritten.
export function projectProposalCatalog(rows:any[],products:any[],company:string){
 const scoped=products.filter(p=>p.company===company),byId=new Map(scoped.map(p=>[p.id,p])),linked=new Set<string>();
 const project=(row:any,p:any)=>{const ready=typeof p.baseMonthly==='number'&&Number.isFinite(p.baseMonthly)&&p.baseMonthly>=0,kind=p.catalogKind==='module'?'module':'plan';return {...row,kind,source:'product',productId:p.id,productVersion:p.version??1,available:ready&&!p.archived,data:{...row.data,kind,name:p.name,cadence:p.type==='Avulsa'?'once':'monthly',price:ready?p.baseMonthly:null,setup:p.baseSetup??null,description:p.description??row.data?.description??'',features:p.features??row.data?.features??'',usage:p.usage??row.data?.usage??'',maxQuantity:p.maxQuantity??10000,unit:p.unit??row.data?.unit??'unidade',archived:!!(p.archived||!ready)}};};
 const result=rows.map(row=>{if(row.kind==='brand')return row;const pid=row.data?.productId;if(!pid)return {...row,source:'legacy'};const p=byId.get(pid);if(!p)return {...row,source:'unavailable',productId:pid,data:{...row.data,archived:true}};linked.add(pid);return project(row,p);});
 for(const p of scoped){if(linked.has(p.id)||p.archived)continue;const kind=p.catalogKind==='module'?'module':'plan';result.push(project({id:'product-'+p.id,kind,virtual:true,data:{kind,description:p.description||'',features:p.features||'',unit:p.unit||'unidade',usage:p.usage||'',archived:false}},p));}
 return result;
}
async function activateFinalContract(db:any,p:any,row:any,sellerId:string,activationStart?:string){
 const prep=row.data.workflow?.contractPreparation;
 if(prep?.status!=='finalized'||!prep.signedFile)throw Error('Finalize e anexe o contrato assinado antes de ativar.');
 const {terms,condition}=prep.document;
 const start=terms.startDate||activationStart;
 if(!isDate(start))throw Error('A versão final precisa informar a data de início operacional.');
 const stateRow=()=>db.from('cm_state').select('*').eq('id',1).single();
 const [initial,profiles,commercial]=await Promise.all([stateRow(),db.from('cm_profiles').select('*'),handleTeams(db,p,{action:'teams-list'})]);
 if(initial.error||profiles.error)throw Error('Não foi possível consultar a operação comercial.');
 const seller=profiles.data.find((v:any)=>v.id===sellerId);
 if(!seller?.active||!memberOf(seller,row.company))throw Error('Selecione um vendedor ativo vinculado à empresa.');
 const dates=condition.billingDates;
 const setup=dates?.setupInstallments??Model.defaultSetupSchedule(condition,start);
 let current=initial.data;
 for(let attempt=0;attempt<3;attempt++){
  const old=current.data;
  const existing=old.contracts.filter((c:any)=>c.company===row.company&&c.sourceProposalId===row.id);
  if(!existing.length&&row.data.demonstrationId&&old.contracts.some((c:any)=>c.company===row.company&&c.sourceDemonstrationId===row.data.demonstrationId))throw Error('Já existe um contrato ativado para esta oportunidade.');
  if(existing.length)return {contractIds:existing.map((c:any)=>c.id),alreadyActivated:true};
  const next=structuredClone(old),year=start.slice(0,4);
  let sequence=1;
  const bundle=quantisInvoiceBundle(condition.items.map((item:any)=>({product:item.productId})),(id:string)=>old.products.find((p:any)=>p.id===id&&p.company===row.company));
  for(const [index,item] of condition.items.entries()){
   const product=old.products.find((v:any)=>v.id===item.productId&&v.company===row.company&&!v.archived);
   if(!product)throw Error('Vincule os itens aceitos a produtos ativos antes de ativar.');
   const billing=billingPolicy(product);
   if((billing.mode==='once')!==(item.cadence==='once'))throw Error('A natureza de cobrança mudou no catálogo. Revise a contratação.');
   const rule=resolveCommercialRule(product,sellerId,row.company,commercial);
   const recurring=item.cadence==='monthly';
   const firstDue=recurring?(dates?.monthlyFirstDue||start):start;
   if(firstDue<start)throw Error('O início operacional deve ser igual ou anterior à primeira mensalidade.');
   const billingDay=recurring?(dates?.monthlyDay||Number(firstDue.slice(-2))):Number(firstDue.slice(-2));
   let id=Date.now()*1000+next.contracts.length;
   while(next.contracts.some((c:any)=>c.id===id))id++;
   while(next.contracts.some((c:any)=>c.code==='CTR-'+year+'-'+String(sequence).padStart(4,'0')))sequence++;
   const ownsSetup=index===(bundle?.plan??0)&&condition.setup>0;
   const contract={
    id,code:'CTR-'+year+'-'+String(sequence++).padStart(4,'0'),saleId:row.id,sourceProposalId:row.id,sourceContractVersion:prep.finalVersion,...(row.data.demonstrationId?{sourceDemonstrationId:row.data.demonstrationId}:{}),
    company:row.company,client:terms.legalName,product:product.id,plan:item.name,seller:sellerId,dev:'',partner:'',
    monthly:Math.round(item.price*100)*item.quantity/100,setup:ownsSetup?condition.setup:0,
    promoMonths:recurring?item.promoMonths:0,promoMonthly:recurring&&item.promoMonths?Math.round(item.promoPrice*100)*item.quantity/100:0,
    start,firstDue,billingDay,nextFeeDue:Model.monthlyDue(firstDue,billingDay,1),
    ...contractSnapshot(product),loyaltyMonths:condition.loyalty,
    status:'Ativo',reviewStatus:'approved',billingMode:billing.mode,billingMonths:billing.mode==='fixed'?billing.months:null,
    cycles:billing.months,setupParts:ownsSetup?setup.length:1,fee:1,paid:false,started:false,accepted:false,schedule:true,
    version:product.version,rules:rule.rules,commercialPolicy:{teamId:rule.teamId,ruleId:rule.ruleId,role:rule.role,productVersion:product.version}
   };
   validateParticipants(contract,profiles.data);
   next.contracts.push(contract);
   for(let fee=1;fee<=billing.months;fee++){
    next.invoices.push({id:crypto.randomUUID(),company:row.company,contractId:id,kind:'fee',fee,
     amount:fee<=contract.promoMonths?contract.promoMonthly:contract.monthly,due:feeDueDate(contract,fee),paidAt:null});
   }
   if(ownsSetup)setup.forEach((part:any,i:number)=>next.invoices.push({id:crypto.randomUUID(),company:row.company,contractId:id,kind:'setup',fee:0,part:i+1,amount:part.amount,due:part.due,paidAt:null}));
  }
  linkQuantisInvoiceBundle(next.contracts.slice(old.contracts.length),bundle);
  const result=await db.from('cm_state').update({data:recordEntityHistory(old,next,p),version:current.version+1,updated_at:new Date().toISOString()})
   .eq('id',1).eq('version',current.version).select('version').maybeSingle();
  if(result.error)throw result.error;
  if(result.data)return {contractIds:next.contracts.filter((c:any)=>c.company===row.company&&c.sourceProposalId===row.id).map((c:any)=>c.id),alreadyActivated:false};
  const refreshed=await stateRow();
  if(refreshed.error)throw refreshed.error;
  current=refreshed.data;
 }
 throw Error('Há alterações simultâneas. Tente ativar novamente.');
}
export async function handleProposals(db:any,p:any,input:any,companies:any[],products:any[]=[],signedContractStorage?:any){
 const {tenant,manager}=proposalAccess(p,companies,input.company),scope=(table:string)=>db.from(table).select('*').eq('tenant_id',tenant).eq('company',input.company);
 const linkedDemo=async(id:any,creating=false)=>{
  if(typeof id!=='string'||!(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)))throw Error('Demonstração vinculada inválida.');
  if(p.role!=='Administrador'&&!(p.modules||[]).includes('Demonstrações'))throw Error('Acesso a Demonstrações necessário.');
  const {data:demo,error}=await db.from('cm_demonstrations').select('id,company_id,sdr_id,closer_id,status,is_completed,archived_at').eq('tenant_id',tenant).eq('company_id',input.company).eq('id',id).maybeSingle();
  if(error||!demo||demo.archived_at||(!manager&&demo.sdr_id!==p.id&&demo.closer_id!==p.id))throw Error('Demonstração indisponível para esta proposta.');
  if(creating&&['fechado','perdido'].includes(demo.status))throw Error('Oportunidade encerrada; propostas anteriores permanecem no histórico.');
  if(creating&&demo.is_completed!==true)throw Error('Confirme o comparecimento na demonstração antes de criar ou enviar a proposta.');
  return demo;
 };
 if(input.action==='demo-proposals'){
  await linkedDemo(input.demonstrationId);
  let q=scope('cm_proposals').eq('data->>demonstrationId',input.demonstrationId).order('updated_at',{ascending:false}).limit(200);
  if(!manager)q=q.eq('created_by',p.id);
  const {data,error}=await q;if(error)throw error;return {proposals:data||[]};
 }
 if(['activate-contract','start-trial'].includes(input.action)){
  const activating=input.action==='activate-contract';
  if(activating&&(!manager||p.role!=='Administrador'&&!(p.modules||[]).includes('Contratos')))throw Error('A ativação exige gestão do módulo Contratos.');
  const {data:row,error}=await scope('cm_proposals').eq('id',input.id).maybeSingle();
  if(error)throw error;
  if(!row||(!manager&&row.created_by!==p.id)||row.data.status!=='accepted'||!row.data.workflow?.acceptance)throw Error('Confirme o aceite da proposta antes de avançar.');
  const demo=row.data.demonstrationId?await linkedDemo(row.data.demonstrationId):null;
  if(demo&&(!demo.is_completed||demo.status==='perdido'))throw Error('A oportunidade não está disponível para avançar.');
  const syncDemo=async(status:string)=>{
   if(!demo||demo.status===status)return true;
   const condition=row.data.workflow.acceptance.option;
   const changes=status==='fechado'?{deal_value_mrr:Model.totals(condition).monthly,deal_value_setup:condition.setup}:{};
   const updated=await db.from('cm_demonstrations').update({status,...changes,updated_at:new Date().toISOString()})
    .eq('tenant_id',tenant).eq('company_id',input.company).eq('id',demo.id).eq('status',demo.status).select('id').maybeSingle();
   return !updated.error&&!!updated.data;
  };
  if(activating){
   if(demo?.status==='fechado'){
    const legacy=await db.from('cm_sales_commissions').select('id').eq('demonstration_id',demo.id).maybeSingle();
    if(legacy.error)throw legacy.error;
    if(legacy.data)throw Error('O CRM já registrou uma comissão para esta oportunidade. Confira o fechamento antes de ativar.');
   }
   const result=await activateFinalContract(db,p,row,input.seller,input.activationStart);
   return {...result,demoSynced:await syncDemo('fechado')};
  }
  if(demo?.status==='fechado'||row.data.workflow.contractPreparation)throw Error('Esta proposta já avançou para a contratação.');
  if(row.data.workflow.trial)return {record:row,demoSynced:await syncDemo('trial')};
  if(input.version!==row.version)throw Error('Outra pessoa alterou esta proposta. Atualize antes de continuar.');
  const at=new Date().toISOString(),workflow=proposalWorkflow(row,p,'start-trial');
  workflow.trial={startedAt:at,startedBy:p.id};
  const saved=await db.from('cm_proposals').update({data:{...proposalSnapshot(row.data),workflow},version:row.version+1,updated_at:at})
   .eq('id',row.id).eq('tenant_id',tenant).eq('company',input.company).eq('version',row.version).select().maybeSingle();
  if(saved.error||!saved.data)throw Error('Conflito de edição. Atualize antes de continuar.');
  return {record:saved.data,demoSynced:await syncDemo('trial')};
 }
 if(['finalize-contract','attach-signed-contract','download-signed-contract'].includes(input.action)){
  if(p.role!=='Administrador'&&!(p.modules||[]).includes('Contratos'))throw Error('Acesso a Contratos necessário.');
  const r=await scope('cm_proposals').eq('id',input.id).maybeSingle();
  if(r.error)throw r.error;
  const previous=r.data, accepted=previous?.data.workflow?.acceptance, preparation=previous?.data.workflow?.contractPreparation;
  if(!previous||(!manager&&previous.created_by!==p.id)||previous.data.status!=='accepted'||!accepted||!preparation)throw Error('Contrato indisponível.');
  if(previous.data.demonstrationId)await linkedDemo(previous.data.demonstrationId);
  const bucket=signedContractStorage;
  if(input.action!=='finalize-contract'&&!bucket)throw Error('Armazenamento de contratos indisponível.');
  if(input.action==='download-signed-contract'){
   if(!preparation.signedFile)throw Error('Contrato assinado indisponível.');
   const {data,error}=await bucket.createSignedUrl(preparation.signedFile.path,60,{download:'contrato-assinado.pdf'});
   if(error||!data?.signedUrl)throw Error('Não foi possível abrir o contrato assinado.');
   return {url:data.signedUrl};
  }
  if(input.action==='finalize-contract'&&preparation.status==='finalized')return {record:previous,preparation};
  if(input.version!==previous.version)throw Error('Outra pessoa alterou este registro. Atualize antes de continuar.');
  const now=new Date().toISOString();
  let updated,path;
  if(input.action==='finalize-contract'){
   if(preparation.status!=='in_preparation'||!preparation.terms?.legalName||!preparation.terms?.clauses)throw Error('Salve a razão social e as cláusulas antes de finalizar.');
   updated={...preparation,status:'finalized',finalizedAt:now,finalizedBy:p.id,finalVersion:previous.version+1,
    document:{terms:structuredClone(preparation.terms),condition:structuredClone(accepted.option),issuer:previous.data.brand.name}};
  }else{
   if(preparation.status!=='finalized'||preparation.signedFile)throw Error('O contrato deve estar finalizado e disponível para receber o PDF assinado.');
   const encoded=input.pdf;
   if(typeof encoded!=='string'||encoded.length>6990508||!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded))throw Error('Envie um PDF de até 5 MB.');
   const bytes=Uint8Array.from(atob(encoded),v=>v.charCodeAt(0));
   if(bytes.length>5*1024*1024||new TextDecoder().decode(bytes.slice(0,5))!=='%PDF-')throw Error('Envie um PDF de até 5 MB.');
   path=[tenant,input.company,'proposal-contracts',previous.id,crypto.randomUUID()+'.pdf'].join('/');
   const upload=await bucket.upload(path,bytes,{contentType:'application/pdf',upsert:false});
   if(upload.error)throw Error('Não foi possível armazenar o PDF assinado.');
   updated={...preparation,signedFile:{path,at:now,by:p.id,size:bytes.length}};
  }
  try{
   const workflow=proposalWorkflow(previous,p,input.action);
   workflow.contractPreparation=updated;
   if(JSON.stringify(workflow).length>1000000)throw Error('Limite de histórico atingido.');
   const saved=await db.from('cm_proposals').update({data:{...proposalSnapshot(previous.data),workflow},version:previous.version+1,updated_at:now}).eq('id',previous.id).eq('tenant_id',tenant).eq('company',input.company).eq('version',previous.version).select().maybeSingle();
   if(saved.error||!saved.data)throw Error('Conflito de edição. Atualize antes de continuar.');
   return {record:saved.data,preparation:updated};
  }catch(error){
   if(path)await bucket.remove([path]);
   throw error;
  }
 }
 if(input.action==='edit-contract-preparation'){
  if(p.role!=='Administrador'&&!(p.modules||[]).includes('Contratos'))throw Error('Acesso a Contratos necessário.');
  const r=await scope('cm_proposals').eq('id',input.id).maybeSingle();if(r.error)throw r.error;const previous=r.data;
  if(!previous||(!manager&&previous.created_by!==p.id))throw Error('Proposta indisponível.');
  const preparation=previous.data.workflow?.contractPreparation;
  if(previous.data.status!=='accepted'||preparation?.status!=='in_preparation')throw Error('Contrato em elaboração indisponível.');
  if(previous.data.demonstrationId)await linkedDemo(previous.data.demonstrationId);
  if(input.version!==previous.version)throw Error('Outra pessoa alterou este registro. Atualize antes de continuar.');
  const source=input.terms;
  if(!source||typeof source!=='object'||Array.isArray(source))throw Error('Termos inválidos.');
  const clean=(key:string,max:number)=>{const v=source[key]??'';if(typeof v!=='string'||v.length>max)throw Error('Campo inválido ou muito longo.');return v.trim();};
  const terms={legalName:clean('legalName',200),taxId:clean('taxId',40),address:clean('address',500),representative:clean('representative',160),startDate:clean('startDate',10),clauses:clean('clauses',12000),signingNotes:clean('signingNotes',2000)};
  if(!terms.legalName)throw Error('Informe a razão social ou nome do cliente.');
  if(terms.startDate&&(!/^\d{4}-\d{2}-\d{2}$/.test(terms.startDate)||!Number.isFinite(Date.parse(terms.startDate+'T12:00:00Z'))||new Date(terms.startDate+'T12:00:00Z').toISOString().slice(0,10)!==terms.startDate))throw Error('Data de início inválida.');
  const workflow=proposalWorkflow(previous,p,'edit-contract-preparation','Termos contratuais atualizados');
  const history=Array.isArray(preparation.termsHistory)?structuredClone(preparation.termsHistory):[];
  if(preparation.terms)history.push({terms:structuredClone(preparation.terms),at:preparation.termsUpdatedAt||preparation.preparedAt,by:preparation.termsUpdatedBy||preparation.preparedBy});
  const updated={...preparation,terms,termsHistory:history,termsUpdatedAt:new Date().toISOString(),termsUpdatedBy:p.id};
  workflow.contractPreparation=updated;
  if(JSON.stringify(workflow).length>1000000)throw Error('Limite de histórico atingido.');
  const saved=await db.from('cm_proposals').update({data:{...proposalSnapshot(previous.data),workflow},version:previous.version+1,updated_at:new Date().toISOString()}).eq('id',previous.id).eq('tenant_id',tenant).eq('company',input.company).eq('version',previous.version).select().maybeSingle();
  if(saved.error||!saved.data)throw Error('Conflito de edição. Atualize antes de continuar.');return {record:saved.data,preparation:updated};
 }
 if(input.action==='prepare-contract'){
  if(p.role!=='Administrador'&&!(p.modules||[]).includes('Contratos'))throw Error('Acesso a Contratos necessário.');
  const r=await scope('cm_proposals').eq('id',input.id).maybeSingle();if(r.error)throw r.error;const previous=r.data;
  if(!previous||(!manager&&previous.created_by!==p.id))throw Error('Proposta indisponível.');
  const accepted=previous.data.workflow?.acceptance;
  if(previous.data.status!=='accepted'||!accepted||!Number.isInteger(accepted.optionIndex)||!accepted.option)throw Error('Registre o aceite de uma condição comercial antes de preparar o contrato.');
  if(previous.data.demonstrationId)await linkedDemo(previous.data.demonstrationId);
  const existing=previous.data.workflow?.contractPreparation;if(existing)return {record:previous,preparation:existing,unchanged:true};
  if(input.version!==previous.version)throw Error('Outra pessoa alterou este registro. Atualize antes de continuar.');
  const snapshot=proposalSnapshot(previous.data),condition=structuredClone(accepted.option);Model.option(condition);
  if(JSON.stringify(condition)!==JSON.stringify(snapshot.options[accepted.optionIndex]))throw Error('A condição aceita não corresponde ao documento registrado.');
  const warnings:string[]=[],items=condition.items.map((item:any)=>{
   const current=products.find(v=>v.company===input.company&&v.id===item.productId);
   if(!item.productId)warnings.push('O item '+item.name+' precisa ser vinculado ao catálogo antes da contratação.');
   else if(!current||current.archived)warnings.push('O item '+item.name+' não está ativo no catálogo atual. Preserve a condição aceita e solicite conferência.');
   else if((current.type==='Avulsa'?'once':'monthly')!==item.cadence)warnings.push('A natureza de cobrança de '+item.name+' mudou; exige conferência antes da contratação.');
   return {...structuredClone(item),currentProductVersion:current?.version??null,priceSnapshotPreserved:true};
  });
  if(condition.setup>0&&items.length>1)warnings.push('A implantação aceita é global; a distribuição por item será definida na conversão financeira, sem alterar o total.');
  const months=[1,...new Set(items.filter((i:any)=>i.cadence==='monthly'&&i.promoMonths>0).map((i:any)=>i.promoMonths+1))].sort((a:any,b:any)=>a-b);
  const preparation={id:'CP-'+previous.id+'-v'+accepted.proposalVersion,status:'in_preparation',source:{proposalId:previous.id,proposalVersion:accepted.proposalVersion,demonstrationId:snapshot.demonstrationId??null,optionIndex:accepted.optionIndex,acceptedAt:accepted.acceptedAt,acceptedBy:accepted.by},company:input.company,client:{name:snapshot.client,contact:snapshot.contact,email:snapshot.email,phone:snapshot.phone,...(snapshot.taxId?{taxId:snapshot.taxId}:{})},commercialResponsible:{name:snapshot.seller,email:snapshot.sellerEmail},conditionName:condition.name,items,setup:{total:condition.setup,parts:condition.parts,installments:Model.setupInstallments(condition)},...(condition.billingDates?{billingDates:structuredClone(condition.billingDates),firstDatedPayment:Model.firstDatedPayment(condition)}:{}),loyaltyMonths:condition.loyalty,payment:condition.payment,notes:condition.notes,monthlyTimeline:months.map(month=>({fromMonth:month,amount:Model.totals(condition,month).monthly})),firstPaymentEstimate:condition.billingDates?(Model.firstDatedPayment(condition)?.amount??null):Model.totals(condition).firstPayment,yearEstimate:Model.periodTotal(condition),warnings,pending:[...(condition.billingDates?['Confirmar data de início operacional e conferir vencimentos aceitos']:['Definir data de início e vencimentos']),'Confirmar responsáveis operacionais e política de comissão','Conferir distribuição da implantação quando aplicável','Converter e aprovar no fluxo financeiro central da fase 5'],preparedAt:new Date().toISOString(),preparedBy:p.id,preparedByName:p.name||'Equipe comercial'};
  const brandRow=await scope('cm_proposal_catalog').eq('kind','brand').maybeSingle();
  if(brandRow.error)throw brandRow.error;
  const clauses=brandRow.data?.data?.contractClauses;
  const contractPreparation=clauses?{...preparation,terms:{
   legalName:snapshot.client,taxId:snapshot.taxId||'',address:'',representative:snapshot.contact,startDate:'',clauses,signingNotes:''
  }}:preparation;
  const workflow={...proposalWorkflow(previous,p,'prepare-contract'),contractPreparation};
  if(JSON.stringify(workflow).length>1000000)throw Error('Limite de histórico atingido; preserve o documento antes de preparar o contrato.');
  const data={...snapshot,workflow};const saved=await db.from('cm_proposals').update({data,version:previous.version+1,updated_at:new Date().toISOString()}).eq('id',previous.id).eq('tenant_id',tenant).eq('company',input.company).eq('version',previous.version).select().maybeSingle();
  if(saved.error||!saved.data)throw Error('Conflito de edição. Atualize antes de continuar.');return {record:saved.data,preparation:contractPreparation};
 }
 if(input.action==='email-prepare'){
  const r=await scope('cm_proposals').eq('id',input.id).maybeSingle();if(r.error)throw r.error;const previous=r.data;
  if(!previous||(!manager&&previous.created_by!==p.id))throw Error('Proposta indisponível.');
  if(input.version!==previous.version)throw Error('Outra pessoa alterou este registro. Atualize antes de continuar.');
  if(!['draft','sent'].includes(previous.data.status)||previous.data.validUntil<proposalDay())throw Error('Proposta indisponível para envio.');
  if(previous.data.demonstrationId)await linkedDemo(previous.data.demonstrationId,true);
  const clean=(value:any,max:number)=>{if(typeof value!=='string'||!value.trim()||value.length>max)throw Error('Revise os dados do e-mail.');return value.trim();};
  const recipient=clean(input.recipient,254),subject=clean(input.subject,200),message=clean(input.message,12000);
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)||/[\r\n]/.test(subject))throw Error('Revise destinatário e assunto.');
  const snapshot=proposalSnapshot(previous.data);Model.proposal(snapshot);
  const workflow:any=proposalWorkflow(previous,p,'email-prepare','Rascunho preparado; nenhum e-mail enviado.');
  workflow.emailPreparation={recipient,subject,message,status:'prepared',provider:'unconfigured',sourceVersion:previous.version,preparedAt:new Date().toISOString(),preparedBy:p.id};
  if(JSON.stringify(workflow).length>1000000)throw Error('Limite de histórico atingido.');
  const saved=await db.from('cm_proposals').update({data:{...snapshot,workflow},version:previous.version+1,updated_at:new Date().toISOString()}).eq('id',previous.id).eq('tenant_id',tenant).eq('company',input.company).eq('version',previous.version).select().maybeSingle();
  if(saved.error||!saved.data)throw Error('Conflito de edição. Atualize antes de salvar.');return {record:saved.data,providerConfigured:false,sent:false};
 }
 if(input.action==='workflow'){
  const r=await scope('cm_proposals').eq('id',input.id).maybeSingle();if(r.error)throw r.error;const previous=r.data;
  if(!previous||(!manager&&previous.created_by!==p.id))throw Error('Proposta indisponível.');
  if(input.version!==previous.version)throw Error('Outra pessoa alterou este registro. Atualize antes de continuar.');
  const current=previous.data.status,action=input.event;
  const transitions:Record<string,string[]>={send:['draft'],accept:['sent','draft'],decline:['sent'],revise:['sent','declined'],archive:['draft','sent','declined'],restore:['archived']};
  if(!Object.prototype.hasOwnProperty.call(transitions,action)||!transitions[action].includes(current))throw Error('Ação não disponível para o status atual.');
  const snapshot=proposalSnapshot(previous.data);Model.proposal(snapshot);
  if(['send','accept'].includes(action)&&snapshot.validUntil<proposalDay())throw Error('Proposta vencida. Crie uma revisão com nova validade.');
  if(['send','accept'].includes(action)&&snapshot.demonstrationId)await linkedDemo(snapshot.demonstrationId,true);
  const channel=input.channel==null?'':input.channel;if(typeof channel!=='string'||!['','email','whatsapp','meeting','other'].includes(channel))throw Error('Canal inválido.');
  const note=typeof input.note==='string'?input.note.trim():'';if(note.length>2000)throw Error('Observação muito longa.');
  if(['send','accept'].includes(action)&&!channel)throw Error('Informe o canal do registro.');
  if(['accept','decline','revise'].includes(action)&&note.length<3)throw Error('Informe a evidência ou motivo do registro.');
  let acceptance:any;
  if(action==='accept'){
   if(!Number.isInteger(input.optionIndex)||input.optionIndex<0||input.optionIndex>=snapshot.options.length)throw Error('Selecione a condição comercial aceita.');
   acceptance={optionIndex:input.optionIndex,option:structuredClone(snapshot.options[input.optionIndex]),proposalVersion:previous.version,acceptedAt:new Date().toISOString(),by:p.id,author:p.name||'Equipe comercial',channel,note,manual:true,acceptedFrom:current};
  }
  const priorArchive=(previous.data.workflow?.history||[]).slice().reverse().find((h:any)=>h.action==='archive');
  if(action==='restore'&&!['draft','sent','declined'].includes(priorArchive?.snapshot?.status))throw Error('Não foi possível identificar o estado anterior ao arquivamento.');
  const status:Record<string,string>={send:'sent',accept:'accepted',decline:'declined',revise:'draft',archive:'archived',restore:priorArchive?.snapshot?.status||'draft'};
  const data={...snapshot,status:status[action],workflow:proposalWorkflow(previous,p,action,channel?channel+' · '+note:note,acceptance)};
  const saved=await db.from('cm_proposals').update({data,version:previous.version+1,updated_at:new Date().toISOString()}).eq('id',previous.id).eq('tenant_id',tenant).eq('company',input.company).eq('version',previous.version).select().maybeSingle();
  if(saved.error||!saved.data)throw Error('Conflito de edição. Atualize antes de continuar.');return {record:saved.data};
 }
 if(input.action==='list'){let q=scope('cm_proposals').order('updated_at',{ascending:false}).limit(200);if(!manager)q=q.eq('created_by',p.id);const [catalog,proposals]=await Promise.all([scope('cm_proposal_catalog').order('updated_at'),q]);if(catalog.error||proposals.error)throw catalog.error||proposals.error;return {catalog:projectProposalCatalog(catalog.data||[],products,input.company),proposals:proposals.data,catalogProducts:manager?products.filter(v=>v.company===input.company).map(v=>({id:v.id,name:v.name,price:v.baseMonthly??null,archived:!!v.archived,type:v.type,kind:v.catalogKind==='module'?'module':'plan'})):[]};}
 if(input.action==='catalog-link'){
  if(!manager||!(p.role==='Administrador'||(p.modules||[]).includes('Produtos e regras')))throw Error('Acesso a Produtos e regras necessário para vincular o catálogo.');
  const r=await scope('cm_proposal_catalog').eq('id',input.id).maybeSingle();if(r.error||!r.data||r.data.kind==='brand')throw Error('Item de catálogo não encontrado.');const previous=r.data;
  if(input.version!==previous.version)throw Error('Outra pessoa alterou este registro. Atualize antes de salvar.');
  const product=products.find(v=>v.company===input.company&&v.id===input.productId&&!v.archived);
  if(!product)throw Error('Selecione um produto ativo da empresa.');
  if((product.catalogKind==='module'?'module':'plan')!==previous.kind)throw Error('Vincule um item da mesma categoria comercial.');
  const all=await scope('cm_proposal_catalog');if(all.error)throw all.error;if((all.data||[]).some((v:any)=>v.id!==previous.id&&v.data?.productId===product.id))throw Error('Este produto já está vinculado a outro item.');
  const data={...previous.data,productId:product.id};
  const saved=await db.from('cm_proposal_catalog').update({data,version:previous.version+1,updated_at:new Date().toISOString()}).eq('id',previous.id).eq('tenant_id',tenant).eq('company',input.company).eq('version',previous.version).select().maybeSingle();if(saved.error||!saved.data)throw Error('Não foi possível vincular. Atualize antes de tentar novamente.');return {record:saved.data};
 }
 const catalogAction=input.action==='catalog-save';if(catalogAction&&!manager)throw Error('Somente gestores podem editar a tabela comercial.');
 if(!catalogAction&&!['save','duplicate'].includes(input.action))throw Error('Ação inválida.');
 const table=catalogAction?'cm_proposal_catalog':'cm_proposals';let previous:any=null;
 if(input.id){const r=await scope(table).eq('id',input.id).maybeSingle();if(r.error)throw r.error;previous=r.data;if(!previous||!manager&&previous.created_by!==p.id)throw Error('Registro não encontrado ou sem permissão.');}
 const kind=catalogAction?input.kind:null;if(catalogAction&&!['plan','module','brand'].includes(kind))throw Error('Tipo inválido.');if(previous&&catalogAction&&kind!==previous.kind)throw Error('O tipo do registro deve ser preservado.');
 if(catalogAction&&!previous&&kind!=='brand')throw Error('Cadastre planos e módulos no catálogo central em Produtos e regras.');
 const data=catalogAction?(kind==='brand'?Model.brand(input.data):Model.item({...input.data,kind})):Model.proposal(input.action==='duplicate'?{...previous?.data,status:'draft'}:input.data);
 if(catalogAction&&kind==='brand'){
  const clauses=input.data.contractClauses??previous?.data?.contractClauses;
  if(clauses!==undefined){
   if(typeof clauses!=='string'||clauses.length>12000)throw Error('O modelo de cláusulas deve ter até 12.000 caracteres.');
   Object.assign(data,{contractClauses:clauses.trim()});
  }
 }
 if(!catalogAction){
  if(input.action==='save'&&((previous&&previous.data.status!=='draft')||data.status!=='draft'))throw Error('Somente rascunhos podem ser editados. Use o fluxo de envio, aceite ou revisão.');
  const priorLink=previous?.data?.demonstrationId;
  if(priorLink&&input.action!=='duplicate'){
   if(data.demonstrationId&&data.demonstrationId!==priorLink)throw Error('O vínculo histórico da proposta não pode ser alterado.');
   data.demonstrationId=priorLink;
  }else if(data.demonstrationId){await linkedDemo(data.demonstrationId,true);}
  // Existing negotiated snapshots remain valid across catalog revisions. A new
  // central item must refer to the current active product, company and version.
  const historical=(previous?.data?.options||[]).flatMap((o:any)=>o.items||[]);
  for(const [index,o] of data.options.entries()){
   const sums=new Map<string,number>();for(const item of o.items){if(item.productId)sums.set(item.productId,(sums.get(item.productId)||0)+item.quantity);}
   for(const [productId,quantity] of sums){const product=products.find(v=>v.id===productId&&v.company===input.company);if(!product||product.maxQuantity===undefined)continue;const oldQuantity=(previous?.data?.options?.[index]?.items||[]).filter((i:any)=>i.productId===productId).reduce((n:number,i:any)=>n+i.quantity,0);if(quantity>product.maxQuantity&&(input.action==='duplicate'||!previous||quantity>oldQuantity))throw Error('Quantidade máxima de '+product.name+': '+product.maxQuantity+' por condição.');}
  }
  for(const o of data.options)for(const item of o.items){
   if(!item.productId)continue; // legacy proposal items are still readable/editable
   const unchangedReference=historical.some((old:any)=>old.productId===item.productId&&old.productVersion===item.productVersion&&old.kind===item.kind&&old.cadence===item.cadence);
   if(unchangedReference)continue;
   const product=products.find(v=>v.id===item.productId&&v.company===input.company&&!v.archived);
   if(!product||typeof product.baseMonthly!=='number'||!Number.isFinite(product.baseMonthly))throw Error('Item indisponível no catálogo central desta empresa.');
   if(item.productVersion!==(product.version??1))throw Error('A versão do produto mudou. Atualize o catálogo antes de incluir o item.');
   if(item.kind!==(product.catalogKind==='module'?'module':'plan')||item.cadence!==(product.type==='Avulsa'?'once':'monthly'))throw Error('A categoria e a natureza do item devem seguir o catálogo central.');
  }
  data.workflow=proposalWorkflow(input.action==='duplicate'?null:previous,p,input.action==='duplicate'?'duplicate':previous?'save':'create');
 }
 if(catalogAction&&previous?.data?.productId){for(const k of ['name','price','setup','cadence','archived','productId'])data[k]=previous.data[k];}
 if(!catalogAction&&data.brand.name.length<2)throw Error('Configure a identidade da empresa.');
 if(input.action==='duplicate'&&!previous)throw Error('Proposta não encontrada.');
 if(previous&&input.action!=='duplicate'){
  if(input.version!==previous.version)throw Error('Outra pessoa alterou este registro. Atualize antes de salvar.');
  const r=await db.from(table).update({data,version:previous.version+1,updated_at:new Date().toISOString()}).eq('id',previous.id).eq('tenant_id',tenant).eq('company',input.company).eq('version',previous.version).select().maybeSingle();if(r.error)throw r.error;if(!r.data)throw Error('Conflito de edição. Atualize antes de salvar.');return {record:r.data};
 }
 const r=await db.from(table).insert({tenant_id:tenant,company:input.company,created_by:p.id,data,...(catalogAction?{kind}:{})}).select().single();if(r.error)throw r.error;return {record:r.data};
}
