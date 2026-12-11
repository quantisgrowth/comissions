-- Apply only after phase1-tenant-boundary.sql; validate in homologation first.
-- A tenant's first operational company has a stable identifier equal to its tenant ID.
begin;

create or replace function public.cm_seed_tenant_state() returns trigger
language plpgsql security invoker set search_path=pg_catalog as $$
begin
  insert into public.cm_tenant_states(tenant_id,data) values(new.id,
    '{"products":[],"users":[],"contracts":[],"invoices":[],"goals":[],"extraCommissions":[],"commissionPayments":{},"commissionPaymentDetails":{},"commissionEdits":{},"commissionHistory":[]}'::jsonb ||
    jsonb_build_object('companies',jsonb_build_array(jsonb_build_object('id',new.id::text,'name',new.name))));
  return new;
end $$;

-- Only update the provisioned company, never rename unrelated group companies.
create or replace function public.cm_sync_tenant_company_name() returns trigger
language plpgsql security invoker set search_path=pg_catalog as $$
begin
  if new.name is not distinct from old.name then return new; end if;
  update public.cm_tenant_states s
  set data=jsonb_set(s.data,'{companies}',(
    select jsonb_agg(case when c.value->>'id'=new.id::text
      then jsonb_set(c.value,'{name}',to_jsonb(new.name)) else c.value end order by c.ordinality)
    from jsonb_array_elements(s.data->'companies') with ordinality as c(value,ordinality)
  )), version=s.version+1, updated_at=now()
  where s.tenant_id=new.id and exists (
    select 1 from jsonb_array_elements(s.data->'companies') c where c->>'id'=new.id::text
  );
  return new;
end $$;
revoke all on function public.cm_sync_tenant_company_name() from public, anon, authenticated;
grant execute on function public.cm_sync_tenant_company_name() to service_role;
drop trigger if exists cm_sync_tenant_company_name on public.cm_tenants;
create trigger cm_sync_tenant_company_name after update of name on public.cm_tenants
for each row execute function public.cm_sync_tenant_company_name();

-- Reconcile only empty organizational states. Do not rewrite any historical company.
update public.cm_tenant_states s
set data=jsonb_set(s.data,'{companies}',jsonb_build_array(jsonb_build_object('id',t.id::text,'name',t.name))),
    version=s.version+1, updated_at=now()
from public.cm_tenants t
where s.tenant_id=t.id and t.active
  and s.data->'companies'='[]'::jsonb
  and s.data->'contracts'='[]'::jsonb and s.data->'products'='[]'::jsonb
  and s.data->'invoices'='[]'::jsonb and s.data->'goals'='[]'::jsonb
  and s.data->'extraCommissions'='[]'::jsonb
  and s.data->'commissionPayments'='{}'::jsonb
  and s.data->'commissionPaymentDetails'='{}'::jsonb
  and s.data->'commissionEdits'='{}'::jsonb
  and s.data->'commissionHistory'='[]'::jsonb;
commit;
