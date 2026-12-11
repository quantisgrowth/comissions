const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { stripTypeScriptTypes } = require('node:module');

(async () => {
  const tsCode = fs.readFileSync('backend/demonstrations.ts', 'utf8');
  const jsCode = stripTypeScriptTypes(tsCode).replace(/^import .*;\n/gm, '').replace(/export /g, '');

  const mockDbData = {
    leads: [],
    demonstrations: [],
    reschedule_logs: [],
    sales_commissions: [],
    webhook_logs: [],
    state: [{id:1,data:{companies:[{id:'quantis'},{id:'other'}],products:[{id:'start',company:'quantis',name:'Lift Start'},{id:'nfse',company:'quantis',name:'NFS-e',catalogKind:'module'},{id:'restricted',company:'quantis'},{id:'other-plan',company:'other'},{id:'retired',company:'quantis',archived:true}]}}],
    teams: [{id:'team-one',company_id:'quantis',active:true}],
    team_members: [{team_id:'team-one',profile_id:'user-closer',commercial_role:'closer',active:true},{team_id:'team-one',profile_id:'user-sdr',commercial_role:'sdr',active:true}],
    team_products: [{team_id:'team-one',product_id:'start'},{team_id:'team-one',product_id:'nfse'}],
    profiles: [
      { id:'admin',active:true,all_companies:true,name:'Administrador' },
      { id:'other-user',active:true,companies:['other'],name:'Outra empresa' },
      { id: 'user-sdr', active:true, all_companies:true, email: 'sdr@example.com', name: 'Lorena SDR' },
      { id: 'user-closer', active:true, all_companies:true, email: 'closer@example.com', name: 'Carlos Closer' }
    ]
  };

  const createQueryBuilder = (table) => {
    let currentData = mockDbData[table.replace('cm_', '')] || [];
    let filters = [];
    let patch;
    const rows = () => currentData.filter(r => filters.every(f => f(r))).map(r => patch ? Object.assign(r, patch) : r);
    let isSingle = false;
    let isMaybeSingle = false;

    const builder = {
      select: () => builder,
      is: (col, val) => { filters.push(row => (row[col] ?? null) === val); return builder; },
      eq: (col, val) => {
        filters.push((row) => row[col] === val);
        return builder;
      },
      in: (col, vals) => {
        const set = new Set(vals);
        filters.push((row) => set.has(row[col]));
        return builder;
      },
      or: () => builder,
      order: () => builder,
      limit: () => builder,
      then: (resolve) => resolve({ data: rows(), error: null }),
      single: async () => {
        isSingle = true;
        const res = rows();
        if (!res.length) throw Error('Row not found');
        return { data: res[0], error: null };
      },
      maybeSingle: async () => {
        isMaybeSingle = true;
        const res = rows();
        return { data: res[0] || null, error: null };
      },
      insert: (payload) => {
        const item = { id: payload.id || 'id-' + Math.random().toString(36).slice(2, 9), ...payload };
        currentData.push(item);
        return {
          select: () => ({
            single: async () => ({ data: item, error: null })
          })
        };
      },
      update: (payload) => { patch = payload; return builder; },
      upsert: (payload, opts) => {
        const onConflict = opts?.onConflict;
        let existing = null;
        if (onConflict && payload[onConflict]) {
          existing = currentData.find(r => r[onConflict] === payload[onConflict]);
        }
        if (existing) {
          Object.assign(existing, payload);
          return {
            select: () => ({
              single: async () => ({ data: existing, error: null })
            })
          };
        }
        const item = { id: payload.id || 'id-' + Math.random().toString(36).slice(2, 9), ...payload };
        currentData.push(item);
        return {
          select: () => ({
            single: async () => ({ data: item, error: null })
          })
        };
      }
    };
    return builder;
  };

  const mockDb = {
    from: (tableName) => createQueryBuilder(tableName),
    async rpc(name,args){
      const d=mockDbData.demonstrations.find(row=>row.id===args.p_demo);
      if(!d)return {data:'not_found',error:null};
      if(name==='cm_crm_reschedule'){
        if(Date.parse(d.current_scheduled_date)===Date.parse(args.p_date))return {data:'already_rescheduled',error:null};
        mockDbData.reschedule_logs.push({demonstration_id:d.id,previous_date:d.current_scheduled_date,new_date:args.p_date,reason:args.p_reason});
        Object.assign(d,{current_scheduled_date:args.p_date,first_scheduled_date:d.first_scheduled_date||args.p_date,reschedule_count:(d.reschedule_count||0)+(d.current_scheduled_date?1:0),status:'agendado',is_completed:false});
        return {data:'rescheduled',error:null};
      }
      if(name==='cm_crm_close_sale'){
        if(mockDbData.sales_commissions.some(row=>row.demonstration_id===d.id))return {data:'already_won',error:null};
        mockDbData.sales_commissions.push({id:'commission-test',demonstration_id:d.id,deal_value_mrr:args.p_mrr,deal_value_setup:args.p_setup,sdr_commission_amount:args.p_sdr,closer_commission_amount:args.p_closer,status_payment:'pendente'});
        Object.assign(d,{status:'fechado',is_completed:true,deal_value_mrr:args.p_mrr,deal_value_setup:args.p_setup});
        return {data:'won',error:null};
      }
      throw Error('Unexpected operation');
    }
  };

  const ctx = {
    Date,
    Math,
    String,
    Number,
    Boolean,
    Array,
    Set,
    Promise,
    Error,
    console
  };

  vm.createContext(ctx);
  vm.runInContext(jsCode, ctx);

  const connection={tenantId:'00000000-0000-0000-0000-000000000001',companyId:'quantis'};
  // 1. Test Webhook demo_scheduled
  const scheduledResult = await ctx.handleCrmWebhook(mockDb, {
    event: 'demo_scheduled',
    company_id: 'quantis',
    data: {
      deal_id: 'deal-101',
      company_name: 'Locadora Alfa',
      contact_name: 'João Gestor',
      email: 'joao@locadoraalfa.com',
      phone: '11999998888',
      sdr_email: 'sdr@example.com',
      closer_email: 'closer@example.com',
      scheduled_at: '2026-11-05T14:00:00Z',
      mrr: 697,
      setup: 790
    }
  }, connection);

  assert.equal(scheduledResult.ok, true);
  assert.equal(scheduledResult.action, 'created');
  assert.equal(mockDbData.leads.length, 1);
  assert.equal(mockDbData.demonstrations.length, 1);
  assert.equal(mockDbData.demonstrations[0].sdr_id, 'user-sdr');
  assert.equal(mockDbData.demonstrations[0].closer_id, 'user-closer');
  assert.equal(mockDbData.demonstrations[0].status, 'agendado');
  assert.equal(mockDbData.demonstrations[0].reschedule_count, 0);

  // 2. Test Idempotency on repeated demo_scheduled
  const retryResult = await ctx.handleCrmWebhook(mockDb, {
    event: 'demo_scheduled',
    company_id: 'quantis',
    data: { deal_id: 'deal-101', email: 'joao@locadoraalfa.com' }
  }, connection);
  assert.equal(retryResult.ok, true);
  assert.equal(mockDbData.demonstrations.length, 1);

  // 3. Test Webhook demo_rescheduled
  const rescheduledResult = await ctx.handleCrmWebhook(mockDb, {
    event: 'demo_rescheduled',
    company_id: 'quantis',
    data: {
      deal_id: 'deal-101',
      new_date: '2026-11-08T15:00:00Z',
      reason: 'Cliente pediu para adiar para a próxima semana'
    }
  }, connection);

  assert.equal(rescheduledResult.ok, true);
  assert.equal(rescheduledResult.action, 'rescheduled');
  assert.equal(mockDbData.demonstrations[0].reschedule_count, 1);
  assert.equal(mockDbData.demonstrations[0].current_scheduled_date, '2026-11-08T15:00:00Z');
  assert.equal(mockDbData.reschedule_logs.length, 1);
  const repeatedReschedule=await ctx.handleCrmWebhook(mockDb,{event:'demo_rescheduled',company_id:'quantis',data:{deal_id:'deal-101',new_date:'2026-11-08T15:00:00Z'}},connection);
  assert.equal(repeatedReschedule.action,'already_rescheduled');
  assert.equal(mockDbData.reschedule_logs.length,1);

  // 4. Test Webhook demo_completed
  const completedResult = await ctx.handleCrmWebhook(mockDb, {
    event: 'demo_completed',
    company_id: 'quantis',
    data: {
      deal_id: 'deal-101',
      completed_at: '2026-11-08T16:00:00Z'
    }
  }, connection);

  assert.equal(completedResult.ok, true);
  assert.equal(mockDbData.demonstrations[0].is_completed, true);
  assert.equal(mockDbData.demonstrations[0].status, 'realizado');
  assert.equal(mockDbData.demonstrations[0].cycle_days, 3); // 08/11 - 05/11 = 3 dias

  // 5. Test Webhook deal_won
  const wonResult = await ctx.handleCrmWebhook(mockDb, {
    event: 'deal_won',
    company_id: 'quantis',
    data: {
      deal_id: 'deal-101',
      mrr: 697,
      setup: 790,
      sdr_commission_amount: 50,
      closer_commission_amount: 209.10
    }
  }, connection);

  assert.equal(wonResult.ok, true);
  assert.equal(mockDbData.demonstrations[0].status, 'fechado');
  assert.equal(mockDbData.sales_commissions.length, 1);
  assert.equal(mockDbData.sales_commissions[0].deal_value_mrr, 697);
  assert.equal(mockDbData.sales_commissions[0].closer_commission_amount, 209.10);
  mockDbData.sales_commissions[0].status_payment='pago';
  const repeatWon=await ctx.handleCrmWebhook(mockDb,{event:'deal_won',company_id:'quantis',data:{deal_id:'deal-101',mrr:697,setup:790,sdr_commission_amount:50,closer_commission_amount:209.10}},connection);
  assert.equal(repeatWon.action,'already_won');
  assert.equal(mockDbData.sales_commissions.length,1);
  assert.equal(mockDbData.sales_commissions[0].status_payment,'pago');

  // 6. Closed opportunities keep the original sale, history and commissions.
  const closedId=mockDbData.demonstrations[0].id;
  const actor={id:'user-closer',role:'Vendedor',all_companies:true};
  await assert.rejects(ctx.handleDemonstrations(mockDb,actor,{action:'demo-reschedule',demoId:closedId,newDate:'2026-11-12T10:00:00Z'}),/encerrada/);
  await assert.rejects(ctx.handleDemonstrations(mockDb,actor,{action:'demo-status-update',demoId:closedId,status:'realizado',isCompleted:true}),/encerrada/);
  const sameClose=await ctx.handleDemonstrations(mockDb,actor,{action:'demo-close-sale',demoId:closedId,mrr:1,setup:1});
  assert.equal(sameClose.unchanged,true);assert.equal(sameClose.commission.status_payment,'pago');assert.equal(sameClose.commission.deal_value_mrr,697);
  const activeDemo=await ctx.handleCrmWebhook(mockDb,{event:'demo_scheduled',data:{deal_id:'operational-2',company_name:'Empresa ativa',closer_email:'closer@example.com',scheduled_at:'2026-11-10T10:00:00Z'}},connection);
  const demoId = activeDemo.demoId;
  const platformReschedule = await ctx.handleDemonstrations(mockDb, {
    id: 'user-closer',
    role: 'Vendedor',
    all_companies: true
  }, {
    action: 'demo-reschedule',
    demoId: demoId,
    newDate: '2026-11-12T10:00:00Z',
    reason: 'Remarcado pelo vendedor na plataforma'
  });

  assert.equal(platformReschedule.rescheduled, true);
  assert.equal(platformReschedule.demo.reschedule_count, 1);
  assert.equal(mockDbData.reschedule_logs.length, 2);

  // 7. Test Operational User Actions: demo-status-update
  const statusUpdate = await ctx.handleDemonstrations(mockDb, {
    id: 'user-closer',
    role: 'Vendedor',
    all_companies: true
  }, {
    action: 'demo-status-update',
    demoId: demoId,
    status: 'realizado',
    isCompleted: true
  });
  assert.equal(statusUpdate.updated, true);
  assert.equal(mockDbData.demonstrations.find(d=>d.id===demoId).status, 'realizado');
  const performed=mockDbData.demonstrations.find(d=>d.id===demoId);const firstCompletion=performed.completed_date;
  const repeatedCompletion=await ctx.handleCrmWebhook(mockDb,{event:'demo_completed',data:{deal_id:'operational-2',completed_at:'2026-11-13T10:00:00Z'}},connection);
  assert.equal(repeatedCompletion.action,'ignored_completed');assert.equal(performed.completed_date,firstCompletion);
  assert.equal((await ctx.handleCrmWebhook(mockDb,{event:'demo_no_show',data:{deal_id:'operational-2'}},connection)).action,'ignored_completed');
  await ctx.handleDemonstrations(mockDb,actor,{action:'demo-status-update',demoId,status:'perdido',isCompleted:false,lossReason:'Sem orçamento'});
  assert.equal(performed.is_completed,true);assert.equal(performed.completed_date,firstCompletion);
  assert.equal((await ctx.handleCrmWebhook(mockDb,{event:'demo_scheduled',data:{deal_id:'operational-2'}},connection)).action,'ignored_lost');

  // 8. Test Operational User Actions: demo-commission-status
  const commId = mockDbData.sales_commissions[0].id;
  const payStatusUpdate = await ctx.handleDemonstrations(mockDb, {
    id: 'admin',
    role: 'Administrador',
    all_companies: true
  }, {
    action: 'demo-commission-status',
    commissionId: commId,
    statusPayment: 'pago'
  });
  assert.equal(payStatusUpdate.updated, true);
  assert.equal(mockDbData.sales_commissions[0].status_payment, 'pago');

  // 9. Test Webhook Logs recording & listing
  assert.equal(mockDbData.webhook_logs.length > 0, true);
  const logsResult = await ctx.handleDemonstrations(mockDb, {
    id: 'admin',
    role: 'Administrador',
    all_companies: true
  }, {
    action: 'webhook-logs-list'
  });
  assert.equal(Array.isArray(logsResult.logs), true);
  assert.equal(logsResult.logs.length, mockDbData.webhook_logs.length);

  const event = { event:'demo_scheduled', company_id:'quantis', data:{ deal_id:'pending-date', company_name:'Empresa teste' } };
  const incoming = await ctx.handleCrmWebhook(mockDb, event, connection);
  assert.equal(incoming.ok, true);
  const pending = mockDbData.demonstrations.find(d => d.id === incoming.demoId);
  assert.equal(pending.current_scheduled_date, null);
  const manager = {id:'admin', role:'Gestor', companies:['quantis']};
  await assert.rejects(ctx.handleDemonstrations(mockDb, {...manager, companies:['other']}, {action:'demo-archive', demoId:pending.id}));
  await assert.rejects(ctx.handleDemonstrations(mockDb, {...manager, role:'Vendedor'}, {action:'demo-archive', demoId:pending.id}));
  await ctx.handleDemonstrations(mockDb, manager, {action:'demo-reschedule', demoId:pending.id, newDate:'2026-11-20T14:00:00-03:00'});
  assert.equal(pending.first_scheduled_date, '2026-11-20T14:00:00-03:00');
  assert.equal(pending.reschedule_count, 0);
  await assert.rejects(ctx.handleDemonstrations(mockDb,manager,{action:'demo-save',demo:{id:pending.id,company_id:'quantis',current_scheduled_date:'2026-11-21T14:00:00-03:00'}}),/Reagendar/);
  const countBeforeManual=mockDbData.reschedule_logs.length;
  await ctx.handleDemonstrations(mockDb,manager,{action:'demo-reschedule',demoId:pending.id,newDate:'2026-11-21T14:00:00-03:00'});
  const duplicateManual=await ctx.handleDemonstrations(mockDb,manager,{action:'demo-reschedule',demoId:pending.id,newDate:'2026-11-21T17:00:00Z'});
  assert.equal(duplicateManual.unchanged,true);assert.equal(mockDbData.reschedule_logs.length,countBeforeManual+1);
  const saved = await ctx.handleDemonstrations(mockDb, manager, {action:'demo-save', demo:{
    id:pending.id, company_id:'quantis', company_name:'Empresa corrigida', contact_name:'Contato corrigido',
    phone:'551100000000', email:'EXEMPLO@EXAMPLE.TEST', segment:'Locação', current_scheduled_date:'2026-11-21T14:00:00-03:00'
  }});
  assert.equal(saved.lead.id, pending.lead_id);
  assert.equal(saved.lead.company_name, 'Empresa corrigida');
  assert.equal(saved.lead.email, 'exemplo@example.test');
  assert.equal(saved.demo.current_scheduled_date, '2026-11-21T14:00:00-03:00');
  assert.equal(saved.demo.first_scheduled_date, '2026-11-20T14:00:00-03:00');
  await ctx.handleDemonstrations(mockDb, manager, {action:'demo-archive', demoId:pending.id});
  assert.ok(pending.archived_at);
  assert.equal((await ctx.handleCrmWebhook(mockDb, event, connection)).action,'ignored_archived');
  // Both entry paths normalize the same fields and reject malformed financial
  // data before creating or editing a lead or demonstration.
  const validInput={company_id:'quantis',company_name:'  Empresa Normalizada  ',email:'  TESTE@EXAMPLE.TEST  ',current_scheduled_date:'2026-11-26T14:00:00-03:00',deal_value_mrr:149,deal_value_setup:390};
  const baseline={leads:mockDbData.leads.length,demos:mockDbData.demonstrations.length};
  for(const invalid of [{deal_value_mrr:-1},{deal_value_setup:true},{deal_value_mrr:1.001},{status:'invalid'},{company_name:{name:'invalid'}},{email:'invalid'},{current_scheduled_date:'invalid'}]) {
    await assert.rejects(ctx.handleDemonstrations(mockDb,manager,{action:'demo-save',demo:{...validInput,...invalid}}));
  }
  assert.equal(mockDbData.leads.length,baseline.leads);assert.equal(mockDbData.demonstrations.length,baseline.demos);
  const manual=await ctx.handleDemonstrations(mockDb,manager,{action:'demo-save',demo:validInput});
  assert.equal(manual.lead.company_name,'Empresa Normalizada');assert.equal(manual.lead.email,'teste@example.test');
  const partial=await ctx.handleDemonstrations(mockDb,manager,{action:'demo-save',demo:{id:manual.demo.id,company_id:'quantis',notes:'Observação atualizada'}});
  assert.equal(partial.demo.deal_value_mrr,149);assert.equal(partial.demo.deal_value_setup,390);assert.equal(partial.lead.id,manual.lead.id);
  const externalPayload={event:'demo_scheduled',data:{deal_id:'norm-1',title:'  Outra Empresa  ',name:'  Contato  ',email:'  OUTRO@EXAMPLE.TEST  ',scheduled_at:'2026-11-26T14:00:00-03:00',mrr:0,deal_value_mrr:999,setup:'390.00'}};
  const beforeExternal=mockDbData.leads.length;
  for(const invalid of [{mrr:[]},{setup:true},{mrr:'1.001'},{email:'invalid'},{scheduled_at:12345},{title:{text:'invalid'}},{deal_id:{id:'invalid'}}]) {
    assert.equal((await ctx.handleCrmWebhook(mockDb,{...externalPayload,data:{...externalPayload.data,...invalid}},connection)).ok,false);
  }
  assert.equal(mockDbData.leads.length,beforeExternal);
  const external=await ctx.handleCrmWebhook(mockDb,externalPayload,connection);
  assert.equal(external.ok,true);const normalizedDemo=mockDbData.demonstrations.find(d=>d.id===external.demoId);const normalizedLead=mockDbData.leads.find(l=>l.id===normalizedDemo.lead_id);
  assert.equal(normalizedDemo.deal_value_mrr,0);assert.equal(normalizedDemo.deal_value_setup,390);assert.equal(normalizedLead.company_name,'Outra Empresa');assert.equal(normalizedLead.contact_name,'Contato');assert.equal(normalizedLead.email,'outro@example.test');
  const selected=await ctx.handleDemonstrations(mockDb,manager,{action:'demo-save',demo:{...validInput,company_name:'Oportunidade com módulo',sdr_id:'user-sdr',closer_id:'user-closer',product_id:'nfse'}});
  assert.equal(selected.demo.product_id,'nfse');assert.equal(selected.demo.sdr_id,'user-sdr');
  for(const invalid of [{productId:'other-plan'},{productId:'retired'},{productId:'restricted'},{closerId:'other-user'},{closerId:'user-sdr'}])await assert.rejects(ctx.handleDemonstrations(mockDb,manager,{action:'demo-assign',demoId:selected.demo.id,...invalid}));
  assert.equal(selected.demo.product_id,'nfse');assert.equal(selected.demo.closer_id,'user-closer');
  const assigned=await ctx.handleDemonstrations(mockDb,manager,{action:'demo-assign',demoId:selected.demo.id,productId:'start'});
  assert.equal(assigned.demo.product_id,'start');assert.equal(assigned.teamIds[0],'team-one');
  const beforeInvalidMapping=mockDbData.leads.length;
  const mapped={event:'demo_scheduled',data:{deal_id:'mapped-external',company_name:'Integração mapeada',closer_email:'closer@example.com',sdr_email:'sdr@example.com',comissions_product_id:'nfse'}};
  assert.equal((await ctx.handleCrmWebhook(mockDb,{...mapped,data:{...mapped.data,comissions_product_id:'restricted'}},connection)).ok,false);
  assert.equal(mockDbData.leads.length,beforeInvalidMapping);
  const mappedResult=await ctx.handleCrmWebhook(mockDb,mapped,connection);assert.equal(mappedResult.ok,true);const mappedDemo=mockDbData.demonstrations.find(d=>d.id===mappedResult.demoId);assert.equal(mappedDemo.product_id,'nfse');
  await ctx.handleCrmWebhook(mockDb,{...mapped,data:{...mapped.data,comissions_product_id:'start'}},connection);assert.equal(mappedDemo.product_id,'nfse');
  console.log('Verified CRM Webhook (scheduled, rescheduled, no_show, completed, deal_won, idempotency), Cycle Days SLA, and Platform Demonstrations management.');
})().catch(e => {
  console.error(e);
  process.exitCode = 1;
});
