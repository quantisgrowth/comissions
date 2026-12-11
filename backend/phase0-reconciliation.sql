-- Comissions 2.0 / Fase 0: linha de base de reconciliação.
-- Somente leitura; executar no projeto correto com acesso autorizado.
-- Retorna um único snapshot agregado, sem nomes de clientes, CPF, dados bancários,
-- tokens, caminhos de documentos ou credenciais. Não é um backup.
-- Reexecutar antes/depois da migração e preservar os resultados em local privado.
WITH
s AS (SELECT version, updated_at, data FROM public.cm_state WHERE id = 1),
companies AS (SELECT x FROM s CROSS JOIN LATERAL jsonb_array_elements(data->'companies') x),
products AS (SELECT x FROM s CROSS JOIN LATERAL jsonb_array_elements(data->'products') x),
contracts AS (SELECT x FROM s CROSS JOIN LATERAL jsonb_array_elements(data->'contracts') x),
invoices AS (SELECT x FROM s CROSS JOIN LATERAL jsonb_array_elements(data->'invoices') x),
goals AS (SELECT x FROM s CROSS JOIN LATERAL jsonb_array_elements(data->'goals') x),
extras AS (SELECT x FROM s CROSS JOIN LATERAL jsonb_array_elements(coalesce(data->'extraCommissions','[]'::jsonb)) x),
invoice_context AS (
  SELECT i.x AS invoice, c.x AS contract, s.data,
    coalesce((i.x->>'amount')::numeric,0) AS amount,
    coalesce((i.x->>'fee')::integer,0) AS fee,
    coalesce((c.x->'rules'->>'months')::integer,6) AS months,
    EXISTS(SELECT 1 FROM (VALUES ('dev-start'),('dev-accept')) AS suffix(k)
      WHERE coalesce(s.data->'commissionPayments','{}'::jsonb) ? ((i.x->>'id')||'-'||suffix.k)
         OR coalesce(s.data->'commissionEdits','{}'::jsonb) ? ((i.x->>'id')||'-'||suffix.k)
         OR EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(s.data->'commissionHistory','[]'::jsonb)) h
                   WHERE h->>'id'=(i.x->>'id')||'-'||suffix.k)) AS legacy_split
  FROM invoices i JOIN contracts c ON c.x->>'id'=i.x->>'contractId' CROSS JOIN s
),
commission_candidates AS (
  SELECT ic.invoice, ic.contract, ic.data, (ic.invoice->>'id')||'-'||r.role AS event_id,
    r.role, r.person, r.value, true AS eligible, false AS cancelled
  FROM invoice_context ic CROSS JOIN LATERAL (VALUES
    ('seller', ic.contract->>'seller', CASE WHEN ic.invoice->>'kind'='fee' THEN ic.amount * CASE WHEN ic.fee=1 THEN coalesce((ic.contract->'rules'->>'first')::numeric,0) WHEN ic.fee<=ic.months THEN coalesce((ic.contract->'rules'->>'next')::numeric,0) ELSE 0 END /100 WHEN ic.invoice->>'kind'='setup' THEN ic.amount*coalesce((ic.contract->'rules'->>'setup')::numeric,0)/100 ELSE 0 END),
    ('dev', ic.contract->>'dev', CASE WHEN ic.invoice->>'kind'='fee' AND ic.fee=1 THEN ic.amount*coalesce((ic.contract->'rules'->>'devFirst')::numeric,0)/100 ELSE 0 END),
    ('partner', ic.contract->>'partner', CASE WHEN ic.invoice->>'kind'='fee' AND ic.fee<=ic.months THEN ic.amount*coalesce((ic.contract->'rules'->>'partner')::numeric,0)/100 ELSE 0 END),
    ('dev-setup', ic.contract->>'dev', CASE WHEN ic.invoice->>'kind'='setup' AND NOT ic.legacy_split THEN ic.amount*coalesce((ic.contract->'rules'->>'devSetup')::numeric,0)/100 ELSE 0 END),
    ('dev-start', ic.contract->>'dev', CASE WHEN ic.invoice->>'kind'='setup' AND ic.legacy_split THEN round(ic.amount*coalesce((ic.contract->'rules'->>'devSetup')::numeric,0)/200,2) ELSE 0 END),
    ('dev-accept', ic.contract->>'dev', CASE WHEN ic.invoice->>'kind'='setup' AND ic.legacy_split THEN round(ic.amount*coalesce((ic.contract->'rules'->>'devSetup')::numeric,0)/100,2)-round(ic.amount*coalesce((ic.contract->'rules'->>'devSetup')::numeric,0)/200,2) ELSE 0 END)
  ) r(role,person,value) WHERE nullif(r.person,'') IS NOT NULL AND r.value>0
  UNION ALL
  SELECT ic.invoice,ic.contract,ic.data,e.x->>'id','extra',e.x->>'person',(e.x->>'amount')::numeric,
    CASE e.x->>'stage' WHEN 'accepted' THEN coalesce((ic.contract->>'accepted')::boolean,false) WHEN 'started' THEN coalesce((ic.contract->>'started')::boolean,false) ELSE true END,
    coalesce((e.x->>'cancelled')::boolean,false)
  FROM extras e JOIN invoice_context ic ON ic.invoice->>'id'=e.x->>'invoiceId' AND ic.contract->>'id'=e.x->>'contractId'
),
commission_rows AS (
  SELECT contract->>'company' AS company, event_id, role,
    CASE WHEN nullif(data->'commissionPayments'->>event_id,'') IS NOT NULL THEN coalesce((data->'commissionPaymentDetails'->event_id->>'amountPaid')::numeric,(data->'commissionEdits'->event_id->>'amount')::numeric,round(value,2)) ELSE coalesce((data->'commissionEdits'->event_id->>'amount')::numeric,round(value,2)) END AS amount,
    nullif(data->'commissionPayments'->>event_id,'') IS NOT NULL AS paid,
    nullif(invoice->>'paidAt','') IS NOT NULL AND eligible
      AND (contract->>'status'='Ativo' OR (contract->>'status'='Cancelado' AND invoice->>'paidAt'<=contract->'cancellation'->>'effectiveEnd' AND invoice->>'due'<contract->'cancellation'->>'effectiveEnd'))
      AND NOT coalesce((invoice->>'archived')::boolean,false) AND NOT coalesce((contract->>'archived')::boolean,false)
      AND coalesce(contract->>'reviewStatus','approved')='approved' AS released
  FROM commission_candidates
  WHERE nullif(data->'commissionPayments'->>event_id,'') IS NOT NULL OR (
    NOT coalesce((invoice->>'archived')::boolean,false) AND NOT coalesce((contract->>'archived')::boolean,false)
    AND NOT coalesce((data->'commissionEdits'->event_id->>'archived')::boolean,false)
    AND NOT cancelled AND coalesce(contract->>'reviewStatus','approved')='approved')
),
financial AS (
  SELECT co.x->>'id' AS company,
    (SELECT count(*) FROM products p WHERE p.x->>'company'=co.x->>'id') AS products,
    (SELECT count(*) FROM contracts c WHERE c.x->>'company'=co.x->>'id') AS contracts,
    (SELECT count(*) FROM contracts c WHERE c.x->>'company'=co.x->>'id' AND c.x->>'status'='Ativo' AND NOT coalesce((c.x->>'archived')::boolean,false) AND coalesce(c.x->>'reviewStatus','approved')='approved') AS active_contracts,
    (SELECT count(*) FROM contracts c WHERE c.x->>'company'=co.x->>'id' AND coalesce((c.x->>'archived')::boolean,false)) AS archived_contracts,
    (SELECT coalesce(sum((c.x->>'monthly')::numeric),0) FROM contracts c JOIN products p ON p.x->>'id'=c.x->>'product' WHERE c.x->>'company'=co.x->>'id' AND c.x->>'status'='Ativo' AND NOT coalesce((c.x->>'archived')::boolean,false) AND coalesce(c.x->>'reviewStatus','approved')='approved' AND coalesce(c.x->>'start','0001-01-01')<=(now() AT TIME ZONE 'America/Sao_Paulo')::date::text AND p.x->>'type'='Recorrente') AS active_mrr,
    (SELECT count(*) FROM invoices i WHERE i.x->>'company'=co.x->>'id') AS invoices,
    (SELECT count(*) FROM invoices i WHERE i.x->>'company'=co.x->>'id' AND nullif(i.x->>'paidAt','') IS NOT NULL) AS paid_invoices,
    (SELECT coalesce(sum((i.x->>'amount')::numeric),0) FROM invoices i WHERE i.x->>'company'=co.x->>'id') AS invoice_face_value,
    (SELECT coalesce(sum(coalesce((i.x->>'totalReceived')::numeric,(i.x->>'amount')::numeric)),0) FROM invoices i WHERE i.x->>'company'=co.x->>'id' AND nullif(i.x->>'paidAt','') IS NOT NULL) AS received,
    (SELECT coalesce(sum(amount),0) FROM invoice_context ic WHERE ic.invoice->>'company'=co.x->>'id' AND nullif(ic.invoice->>'paidAt','') IS NULL AND NOT coalesce((ic.invoice->>'archived')::boolean,false) AND NOT coalesce((ic.contract->>'archived')::boolean,false) AND coalesce(ic.contract->>'reviewStatus','approved')='approved' AND ic.contract->>'status'='Ativo') AS open_active_invoices,
    (SELECT count(*) FROM goals g WHERE g.x->>'company'=co.x->>'id') AS goals,
    (SELECT count(*) FROM commission_rows r WHERE r.company=co.x->>'id') AS commission_events,
    (SELECT coalesce(sum(amount),0) FROM commission_rows r WHERE r.company=co.x->>'id') AS commission_total,
    (SELECT coalesce(sum(amount),0) FROM commission_rows r WHERE r.company=co.x->>'id' AND paid) AS commission_paid,
    (SELECT coalesce(sum(amount),0) FROM commission_rows r WHERE r.company=co.x->>'id' AND released AND NOT paid) AS commission_released_unpaid,
    (SELECT coalesce(sum(amount),0) FROM commission_rows r WHERE r.company=co.x->>'id' AND NOT released AND NOT paid) AS commission_forecast
  FROM companies co
),
integrity AS (
  SELECT
    (SELECT count(*) FROM contracts c WHERE NOT EXISTS(SELECT 1 FROM companies co WHERE co.x->>'id'=c.x->>'company')) AS contracts_without_company,
    (SELECT count(*) FROM contracts c WHERE NOT EXISTS(SELECT 1 FROM products p WHERE p.x->>'id'=c.x->>'product' AND p.x->>'company'=c.x->>'company')) AS contracts_without_product,
    (SELECT count(*) FROM invoices i WHERE NOT EXISTS(SELECT 1 FROM contracts c WHERE c.x->>'id'=i.x->>'contractId' AND c.x->>'company'=i.x->>'company')) AS invoices_without_contract,
    (SELECT count(*) FROM public.cm_documents d WHERE NOT EXISTS(SELECT 1 FROM contracts c WHERE coalesce(c.x->>'saleId','legacy-'||(c.x->>'id'))=d.sale_id AND c.x->>'company'=d.company)) AS documents_without_sale,
    (SELECT count(*) FROM public.cm_documents d WHERE d.status='ready' AND NOT EXISTS(SELECT 1 FROM storage.objects o WHERE o.bucket_id='sale-documents' AND o.name=d.object_path)) AS ready_documents_without_object,
    (SELECT count(*) FROM public.cm_demonstrations d LEFT JOIN public.cm_leads l ON l.id=d.lead_id WHERE l.id IS NULL OR l.company_id IS DISTINCT FROM d.company_id OR l.tenant_id IS DISTINCT FROM d.tenant_id) AS demonstrations_without_consistent_lead,
    (SELECT count(*) FROM public.cm_sales_commissions sc WHERE sc.contract_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM contracts c WHERE c.x->>'id'=sc.contract_id::text)) AS crm_commissions_with_missing_contract,
    (SELECT count(*) FROM public.cm_sales_commissions WHERE contract_id IS NULL) AS crm_commissions_unlinked,
    (SELECT count(*) FROM public.cm_profiles p WHERE p.auth_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM auth.users u WHERE u.id=p.auth_id)) AS profiles_without_auth_user,
    (SELECT count(*) FROM (SELECT x->>'id' FROM invoices GROUP BY x->>'id' HAVING count(*)>1) d) AS duplicated_invoice_ids,
    (SELECT count(*) FROM (SELECT x->>'id' FROM contracts GROUP BY x->>'id' HAVING count(*)>1) d) AS duplicated_contract_ids
),
inventory AS (
  SELECT 'cm_state' AS entity,count(*) AS records FROM public.cm_state UNION ALL
  SELECT 'cm_profiles',count(*) FROM public.cm_profiles UNION ALL SELECT 'auth.users',count(*) FROM auth.users UNION ALL
  SELECT 'cm_invites',count(*) FROM public.cm_invites UNION ALL SELECT 'cm_audit',count(*) FROM public.cm_audit UNION ALL
  SELECT 'cm_documents',count(*) FROM public.cm_documents UNION ALL SELECT 'cm_job_titles',count(*) FROM public.cm_job_titles UNION ALL
  SELECT 'cm_personal_profiles',count(*) FROM public.cm_personal_profiles UNION ALL SELECT 'cm_tenants',count(*) FROM public.cm_tenants UNION ALL
  SELECT 'cm_teams',count(*) FROM public.cm_teams UNION ALL SELECT 'cm_team_members',count(*) FROM public.cm_team_members UNION ALL
  SELECT 'cm_team_products',count(*) FROM public.cm_team_products UNION ALL SELECT 'cm_commission_rules',count(*) FROM public.cm_commission_rules UNION ALL
  SELECT 'cm_leads',count(*) FROM public.cm_leads UNION ALL SELECT 'cm_demonstrations',count(*) FROM public.cm_demonstrations UNION ALL
  SELECT 'cm_reschedule_logs',count(*) FROM public.cm_reschedule_logs UNION ALL SELECT 'cm_sales_commissions',count(*) FROM public.cm_sales_commissions UNION ALL
  SELECT 'cm_webhook_logs',count(*) FROM public.cm_webhook_logs UNION ALL SELECT 'cm_proposal_catalog',count(*) FROM public.cm_proposal_catalog UNION ALL
  SELECT 'cm_proposals',count(*) FROM public.cm_proposals UNION ALL SELECT 'storage.buckets',count(*) FROM storage.buckets UNION ALL SELECT 'storage.objects',count(*) FROM storage.objects
),
files AS (
  SELECT b.id AS bucket,b.public,count(o.id) AS objects,
    coalesce(sum(CASE WHEN o.metadata->>'size' ~ '^[0-9]+$' THEN (o.metadata->>'size')::bigint ELSE 0 END),0) AS bytes
  FROM storage.buckets b LEFT JOIN storage.objects o ON o.bucket_id=b.id GROUP BY b.id,b.public
),
crm AS (
  SELECT d.company_id,c.status_payment,count(*) AS records,sum(c.sdr_commission_amount) AS sdr_amount,sum(c.closer_commission_amount) AS closer_amount
  FROM public.cm_sales_commissions c JOIN public.cm_demonstrations d ON d.id=c.demonstration_id GROUP BY d.company_id,c.status_payment
)
SELECT jsonb_build_object(
  'captured_at',now(), 'version',s.version,'state_updated_at',s.updated_at,
  'state_checksum',md5(s.data::text),
  'state_collection_counts',(SELECT jsonb_object_agg(k, CASE WHEN jsonb_typeof(v)='array' THEN jsonb_array_length(v) WHEN jsonb_typeof(v)='object' THEN (SELECT count(*) FROM jsonb_object_keys(v)) ELSE NULL END) FROM jsonb_each(s.data) t(k,v)),
  'inventory',(SELECT jsonb_object_agg(entity,records) FROM inventory),
  'financial_by_company',(SELECT jsonb_agg(to_jsonb(f) ORDER BY company) FROM financial f),
  'integrity',(SELECT to_jsonb(i) FROM integrity i),
  'storage',(SELECT jsonb_agg(to_jsonb(f) ORDER BY bucket) FROM files f),
  'crm_commissions',(SELECT coalesce(jsonb_agg(to_jsonb(c) ORDER BY company_id,status_payment),'[]'::jsonb) FROM crm c)
) AS reconciliation FROM s;
