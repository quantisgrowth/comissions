-- Comissions: exportação lógica de dados de aplicação, sem Docker.
-- Executar SOMENTE como SELECT no SQL Editor do projeto autorizado e baixar CSV.
-- Este arquivo NÃO é um dump integral do PostgreSQL. Não inclui Auth, segredos,
-- hashes de convite nem payload/resposta brutos de webhooks. O Storage contém
-- apenas metadados; baixar os objetos dos buckets separadamente.
-- O CSV contém dados privados: conservar fora do Git e em armazenamento protegido.
-- Um único statement usa um snapshot consistente das tabelas consultadas.

select 'public.cm_audit' as entity, count(*)::bigint as records, coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text),'[]'::jsonb)::text as records_json from public.cm_audit t
union all
select 'public.cm_commission_rules', count(*)::bigint, coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text),'[]'::jsonb)::text from public.cm_commission_rules t
union all
select 'public.cm_demonstrations', count(*)::bigint, coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text),'[]'::jsonb)::text from public.cm_demonstrations t
union all
select 'public.cm_documents', count(*)::bigint, coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text),'[]'::jsonb)::text from public.cm_documents t
union all
select 'public.cm_invites', count(*)::bigint, coalesce(jsonb_agg(to_jsonb(t) - 'token_hash' order by (to_jsonb(t) - 'token_hash')::text),'[]'::jsonb)::text from public.cm_invites t
union all
select 'public.cm_job_titles', count(*)::bigint, coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text),'[]'::jsonb)::text from public.cm_job_titles t
union all
select 'public.cm_leads', count(*)::bigint, coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text),'[]'::jsonb)::text from public.cm_leads t
union all
select 'public.cm_personal_profiles', count(*)::bigint, coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text),'[]'::jsonb)::text from public.cm_personal_profiles t
union all
select 'public.cm_profiles', count(*)::bigint, coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text),'[]'::jsonb)::text from public.cm_profiles t
union all
select 'public.cm_proposal_catalog', count(*)::bigint, coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text),'[]'::jsonb)::text from public.cm_proposal_catalog t
union all
select 'public.cm_proposals', count(*)::bigint, coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text),'[]'::jsonb)::text from public.cm_proposals t
union all
select 'public.cm_reschedule_logs', count(*)::bigint, coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text),'[]'::jsonb)::text from public.cm_reschedule_logs t
union all
select 'public.cm_sales_commissions', count(*)::bigint, coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text),'[]'::jsonb)::text from public.cm_sales_commissions t
union all
select 'public.cm_state', count(*)::bigint, coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text),'[]'::jsonb)::text from public.cm_state t
union all
select 'public.cm_team_members', count(*)::bigint, coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text),'[]'::jsonb)::text from public.cm_team_members t
union all
select 'public.cm_team_products', count(*)::bigint, coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text),'[]'::jsonb)::text from public.cm_team_products t
union all
select 'public.cm_teams', count(*)::bigint, coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text),'[]'::jsonb)::text from public.cm_teams t
union all
select 'public.cm_tenants', count(*)::bigint, coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text),'[]'::jsonb)::text from public.cm_tenants t
union all
select 'public.cm_webhook_logs', count(*)::bigint, coalesce(jsonb_agg(to_jsonb(t) - 'payload' - 'response' order by (to_jsonb(t) - 'payload' - 'response')::text),'[]'::jsonb)::text from public.cm_webhook_logs t
union all
select 'storage.buckets', count(*)::bigint, coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name,'public',public) order by id),'[]'::jsonb)::text from storage.buckets
union all
select 'storage.objects', count(*)::bigint, coalesce(jsonb_agg(jsonb_build_object('id',id,'bucket_id',bucket_id,'name',name,'metadata',metadata,'created_at',created_at,'updated_at',updated_at) order by id),'[]'::jsonb)::text from storage.objects
order by entity;
