#!/usr/bin/env python3
"""Build an isolated test fixture from the Phase 0 CSV, without secrets or PII.

Prints SQL only. Never connects to a database. Apply to empty homologation only.
Retains business amounts, dates, statuses and relationships, not real identities.
Storage objects are not inserted into managed storage tables; documents are archived.
"""
import csv
import hashlib
import json
import re
import sys
import uuid

csv.field_size_limit(20 * 1024 * 1024)
with open(sys.argv[1], encoding='utf-8-sig', newline='') as fh:
    source = {r['entity']: json.loads(r['records_json']) for r in csv.DictReader(fh)}

tables = ['cm_tenants','cm_profiles','cm_job_titles','cm_personal_profiles','cm_invites',
          'cm_teams','cm_team_members','cm_team_products','cm_commission_rules','cm_leads',
          'cm_demonstrations','cm_reschedule_logs','cm_sales_commissions','cm_webhook_logs',
          'cm_documents','cm_proposal_catalog','cm_proposals','cm_audit','cm_state']
assert all('public.' + t in source for t in tables)
state = source['public.cm_state'][0]['data']
ids = {'00000000-0000-0000-0000-000000000001':'00000000-0000-0000-0000-000000000001'}
companies = {r['id'] for r in state['companies']}
assert companies <= {'quantis','frotlog','lb'}, 'Review the company mappings before exporting'
ids.update({c:c for c in companies})

def register(v, prefix=None):
    if isinstance(v, str) and v and v not in ids:
        ids[v] = f'{prefix}-{len(ids)}' if prefix else str(uuid.uuid4())

for t in tables:
    if t == 'cm_state':
        continue
    for r in source['public.' + t]:
        register(r.get('id'))
        if t in ('cm_demonstrations','cm_webhook_logs'):
            register(r.get('crm_deal_id') or r.get('deal_id'), 'deal')
for name, prefix in [('products','product'),('invoices','invoice'),('goals','goal')]:
    for r in state.get(name, []):
        register(r['id'], prefix)
for r in state.get('contracts', []):
    register(r.get('saleId'), 'sale')
    register(r.get('portalRequestId'), 'request')
    for event in r.get('reviewHistory', []):
        register(event.get('id'), 'review')

def reference(v):
    if v in ids:
        return ids[v]
    # Commission event IDs consist of an invoice ID and a role suffix.
    for old in sorted(ids, key=len, reverse=True):
        if v.startswith(old + '-') and v[len(old):] in {
            '-seller','-dev','-partner','-dev-start','-dev-accept','-dev-setup'
        }:
            return ids[old] + v[len(old):]
    if v == '':
        return ''
    return 'fixture-reference'

refkeys = {'id','company','company_id','product','product_id','tenant_id','profile_id',
           'team_id','lead_id','sdr_id','closer_id','actor_id','actor','created_by','uploaded_by',
           'job_title_id','demonstration_id','contract_id','contractId','seller','dev','partner',
           'payer','commissionPayer','by','saleId','sale_id','portalRequestId','catalogId',
           'crm_deal_id','deal_id','companies'}
datekeys = {'start','due','firstDue','nextFeeDue','paidAt','reportedPaidAt','reportedFeePaidAt',
            'reportedSetupPaidAt','plannedDate','at','issued','validUntil','created_at',
            'updated_at','expires_at','used_at','first_scheduled_date','current_scheduled_date',
            'completed_date','archived_at','closed_date','previous_date','new_date','period',
            'effectiveEnd','effectiveStart','noticeDate'}
date_pattern = re.compile(r'^\d{4}-\d{2}(?:-\d{2}(?:[T ][0-9:.+-]+Z?)?)?$')
enums = {
    'role': {'Administrador','Gestor','Colaborador','Vendedor','Desenvolvedor'},
    'status': {'Ativo','Cancelado','Pendente','pending','processing','accepted','revoked','ready','rejected','archived',
               'agendado','aguardando_reagendamento','demo_follow_up','trial','realizado','fechado','perdido',
               'draft','sent','approved','declined','approved','rejected','accepted','cancelled','expired'},
    'reviewStatus': {'approved','submitted','draft','rejected','pending','returned'},
    'kind': {'fee','setup','plan','module','brand'}, 'type': {'Recorrente','Avulsa'},
    'billingMode': {'ongoing','fixed','once'}, 'cadence': {'monthly','once','one_time','annual'},
    'commercial_role': {'closer','sdr','leader','bdr','account_manager'},
    'role_target': {'closer','sdr','leader','bdr','account_manager','dev','partner'},
    'status_payment': {'pendente','aprovado','pago','cancelado'},
    'status_text': {'success','error','warning','ignored'},
    'content_type': {'application/pdf','image/jpeg','image/png'},
    'modules': {'Visão geral','Empresas','Demonstrações','Contratos','Recebíveis','Comissões','Produtos e regras','Metas','Propostas','Usuários e acessos'},
    'plan': {'standard','enterprise','free','pro'},
}
safe_fields = set(refkeys) | datekeys | set(enums) | {
    'amount','amountPaid','amount_received','monthly','setup','price','promoPrice','promoMonths','quantity',
    'billingDay','billingMonths','cycles','fee','part','setupParts','baseMonthly','baseSetup','loyaltyMonths',
    'noticeDays','penaltyPercent','waivedSetupLoyaltyMonths','devFirst','devSetup','first','next','months',
    'version','commissionPayDay','day','actualClients','actualMrr','actualRevenue','clients','mrr','revenue',
    'autoActual','archived','accepted','paid','started','schedule','setupWaived','setupConfirmed','loyalty','parts',
    'active','all_companies','is_superadmin','is_completed','reschedule_count','cycle_days','deal_value_mrr',
    'deal_value_setup','sdr_commission_amount','closer_commission_amount','first_fee_percent','next_fee_percent',
    'setup_percent','status_code','size_bytes','attempts','pending_avatar_size','cancelled','stage','role','fields',
    'companies','products','contracts','invoices','goals','extraCommissions','users','commissionPayments',
    'commissionPaymentDetails','commissionEdits','commissionHistory','commissionPayDates','dates','history','before',
    'after','reviewHistory','rules','contractPolicy','cancellation','data','brand','options','items',
    'name','client','contact','email','phone','diagnosis','description','features','usage','message','reason','action',
    'author','sellerEmail','title','payment','notes','code','color','logo','cover','headline','subtitle','website',
    'benefits','resources','implementation','terms','closing','unit','event','error_message','segment','loss_reason',
    'company_name','contact_name','document_cnpj','legal_name','slug','auth_id','full_name','cpf','contact_email',
    'bank_name','bank_agency','bank_account','bank_holder','pix_key','avatar_path','pending_avatar_path',
    'pending_avatar_type','object_path','token_hash','payload','response','created_at','updated_at','totalReceived',
}
private_keys = {'auth_id','cpf','document_cnpj','bank_name','bank_agency','bank_account','bank_holder','pix_key',
                'avatar_path','pending_avatar_path','pending_avatar_type','pending_avatar_size','contact_email','phone',
                'sellerEmail','email','logo','cover','website'}
mapfields = {'commissionPayments','commissionPaymentDetails','commissionEdits'}

def clean(v, key=''):
    if v is None or isinstance(v, bool):
        return v
    if isinstance(v, (int,float)):
        return v if key in safe_fields else None
    if isinstance(v, list):
        return [clean(x, key) for x in v]
    if isinstance(v, dict):
        out = {}
        for k,x in v.items():
            if key in mapfields:
                out[reference(k)] = clean(x, 'at' if key == 'commissionPayments' else '')
            elif key in {'commissionPayDates','dates'}:
                if date_pattern.fullmatch(k):
                    out[k] = clean(x, 'plannedDate')
            elif k in safe_fields:
                out[k] = clean(x,k)
        return out
    if not isinstance(v, str):
        raise TypeError('Unsupported field')
    if key in private_keys:
        return None
    if key in refkeys:
        return reference(v)
    if key in datekeys and date_pattern.fullmatch(v):
        return v
    if key in enums and v in enums[key]:
        return v
    if key == 'fields' and v in safe_fields:
        return v
    return 'Teste' if v else ''

fixtures = {}
for t in tables:
    rows = []
    for n,old in enumerate(source['public.'+t], 1):
        r = clean(old)
        if t == 'cm_tenants':
            # Existing legacy tenant ID must match the schema seed.
            r.update(slug=f'tenant-teste-{n}',name=f'Organização teste {n}',legal_name=None,document_cnpj=None)
        elif t == 'cm_profiles':
            r.update(name=f'Pessoa teste {n}',email=f'usuario{n}@example.invalid',auth_id=None)
        elif t == 'cm_personal_profiles':
            r.update(full_name=f'Pessoa teste {n}',job_title_id=r['job_title_id'],pending_avatar_size=None)
        elif t == 'cm_invites':
            r.update(token_hash=hashlib.sha256(uuid.uuid4().bytes).hexdigest(),status='revoked')
        elif t == 'cm_job_titles':
            r['name']=f'Cargo teste {n}'
        elif t == 'cm_leads':
            r.update(company_name=f'Lead teste {n}',contact_name=f'Contato teste {n}',email=None,phone=None)
        elif t == 'cm_webhook_logs':
            r.update(payload={},response=None,error_message=None,event='fixture_event')
        elif t == 'cm_documents':
            r.update(name=f'Documento teste {n}',object_path=f'fixture/{n}',status='archived')
        elif t == 'cm_proposal_catalog':
            r['data']['name']=f'Item teste {n}'
        elif t == 'cm_state':
            # The top-level numeric state ID is preserved, as are financial amounts.
            for i,c in enumerate(r['data']['companies'],1): c['name']=f'Empresa teste {i}'
            for i,p in enumerate(r['data']['products'],1): p['name']=f'Produto teste {i}'
            for i,c in enumerate(r['data']['contracts'],1):
                c.update(client=f'Cliente teste {i}',code=f'CTR-2026-{i:04d}',plan='Plano teste')
        rows.append(r)
    fixtures[t] = rows

def literal(v):
    # Dollar-quote a JSON literal; content is synthesized, never raw production text.
    value=json.dumps(v,ensure_ascii=False,separators=(',',':'))
    assert '$fixture$' not in value
    return '$fixture$'+value+'$fixture$::jsonb'

print('begin;')
print("do $$ begin if (select version from public.cm_state where id=1) <> 0 or exists(select 1 from public.cm_profiles) then raise exception 'Expected empty homologation baseline'; end if; end $$;")
for t,rows in fixtures.items():
    if not rows: continue
    expr=f'jsonb_populate_recordset(null::public.{t},{literal(rows)})'
    if t == 'cm_tenants':
        print(f'insert into public.{t} select * from {expr} on conflict(id) do update set slug=excluded.slug,name=excluded.name,legal_name=excluded.legal_name,document_cnpj=excluded.document_cnpj,active=excluded.active,plan=excluded.plan,created_at=excluded.created_at,updated_at=excluded.updated_at;')
    elif t == 'cm_state':
        print(f'update public.cm_state s set data=f.data, version=f.version, updated_at=f.updated_at from {expr} f where s.id=f.id;')
    elif t == 'cm_audit':
        print(f'insert into public.{t} overriding system value select * from {expr};')
        print("select setval(pg_get_serial_sequence('public.cm_audit','id'),(select max(id) from public.cm_audit),true);")
    else:
        print(f'insert into public.{t} select * from {expr};')
print('commit;')
