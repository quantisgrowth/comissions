-- Phase 1 / incremental tenant ownership foundation. Apply in homologation first.
-- Keep cm_state intact as the pre-cutover checkpoint. Do not deploy the new
-- API to production until the remainder of the tenant authorization work is validated.
begin;

do $$
begin
  if (select count(*) from public.cm_tenants) <> 1 or not exists (
    select 1 from public.cm_tenants where id='00000000-0000-0000-0000-000000000001'
  ) or (select count(*) from public.cm_state) <> 1 then
    raise exception 'Legacy ownership requires explicit reconciliation before migration';
  end if;
end $$;

create table public.cm_tenant_states (
  tenant_id uuid primary key references public.cm_tenants(id),
  id integer not null default 1 check (id=1),
  version bigint not null default 0 check (version>=0),
  data jsonb not null check (jsonb_typeof(data)='object'),
  updated_at timestamptz not null default now()
);
alter table public.cm_tenant_states enable row level security;
revoke all on public.cm_tenant_states from public, anon, authenticated;
grant select,insert,update,delete on public.cm_tenant_states to service_role;
create policy server_only on public.cm_tenant_states for all to anon, authenticated using(false) with check(false);

insert into public.cm_tenant_states(tenant_id,id,version,data,updated_at)
select '00000000-0000-0000-0000-000000000001',id,version,data,updated_at from public.cm_state;

-- The transition is allowed only when the legacy data has one known owner.
update public.cm_profiles set tenant_id='00000000-0000-0000-0000-000000000001' where tenant_id is null;
alter table public.cm_profiles alter column tenant_id set not null;

-- Explicit ownership on dependent records. Derive it from existing relations.
alter table public.cm_documents add column tenant_id uuid references public.cm_tenants(id);
update public.cm_documents d set tenant_id=p.tenant_id from public.cm_profiles p where d.uploaded_by=p.id;
alter table public.cm_job_titles add column tenant_id uuid references public.cm_tenants(id);
update public.cm_job_titles j set tenant_id=coalesce((select p.tenant_id from public.cm_profiles p where p.id=j.created_by),'00000000-0000-0000-0000-000000000001'::uuid);
alter table public.cm_personal_profiles add column tenant_id uuid references public.cm_tenants(id);
update public.cm_personal_profiles r set tenant_id=p.tenant_id from public.cm_profiles p where r.profile_id=p.id;
alter table public.cm_invites add column tenant_id uuid references public.cm_tenants(id);
update public.cm_invites i set tenant_id=p.tenant_id from public.cm_profiles p where i.profile_id=p.id;
alter table public.cm_reschedule_logs add column tenant_id uuid references public.cm_tenants(id);
update public.cm_reschedule_logs l set tenant_id=d.tenant_id from public.cm_demonstrations d where l.demonstration_id=d.id;
alter table public.cm_sales_commissions add column tenant_id uuid references public.cm_tenants(id);
update public.cm_sales_commissions c set tenant_id=d.tenant_id from public.cm_demonstrations d where c.demonstration_id=d.id;
alter table public.cm_audit add column tenant_id uuid references public.cm_tenants(id);
update public.cm_audit a set tenant_id=coalesce((select p.tenant_id from public.cm_profiles p where p.id=a.actor),'00000000-0000-0000-0000-000000000001'::uuid);

-- Nullable ownership existed on some CRM records in the one-tenant baseline.
update public.cm_leads set tenant_id='00000000-0000-0000-0000-000000000001' where tenant_id is null;
update public.cm_demonstrations d set tenant_id=l.tenant_id from public.cm_leads l where d.lead_id=l.id and d.tenant_id is null;
update public.cm_reschedule_logs l set tenant_id=d.tenant_id from public.cm_demonstrations d where l.demonstration_id=d.id and l.tenant_id is null;
update public.cm_sales_commissions c set tenant_id=d.tenant_id from public.cm_demonstrations d where c.demonstration_id=d.id and c.tenant_id is null;
update public.cm_webhook_logs set tenant_id='00000000-0000-0000-0000-000000000001' where tenant_id is null;

-- Protect every owned table, including legacy CRM tables, before routing traffic.
do $$
declare t text;
begin
  foreach t in array array['cm_profiles','cm_invites','cm_audit','cm_documents','cm_job_titles','cm_personal_profiles','cm_teams','cm_team_members','cm_team_products','cm_commission_rules','cm_leads','cm_demonstrations','cm_reschedule_logs','cm_sales_commissions','cm_webhook_logs','cm_proposal_catalog','cm_proposals'] loop
    execute format('alter table public.%I alter column tenant_id set not null', t);
    execute format('create index if not exists %I on public.%I(tenant_id)', t||'_tenant_owner_idx',t);
    execute format('alter table public.%I enable row level security',t);
    execute format('revoke all on public.%I from public, anon, authenticated',t);
  end loop;
end $$;

-- A title name is unique within an organization, not across the platform.
alter table public.cm_job_titles drop constraint cm_job_titles_name_key;
alter table public.cm_job_titles add constraint cm_job_titles_tenant_name_key unique(tenant_id,name);

-- Compound references prohibit linking related records across organizations.
alter table public.cm_profiles add constraint cm_profiles_tenant_id_key unique(tenant_id,id);
alter table public.cm_teams add constraint cm_teams_tenant_id_key unique(tenant_id,id);
alter table public.cm_job_titles add constraint cm_job_titles_tenant_id_key unique(tenant_id,id);
alter table public.cm_leads add constraint cm_leads_tenant_id_key unique(tenant_id,id);
alter table public.cm_demonstrations add constraint cm_demonstrations_tenant_id_key unique(tenant_id,id);
alter table public.cm_invites add constraint cm_invites_owner_fk foreign key(tenant_id,profile_id) references public.cm_profiles(tenant_id,id);
alter table public.cm_documents add constraint cm_documents_uploader_owner_fk foreign key(tenant_id,uploaded_by) references public.cm_profiles(tenant_id,id);
alter table public.cm_personal_profiles add constraint cm_personal_profiles_owner_fk foreign key(tenant_id,profile_id) references public.cm_profiles(tenant_id,id);
alter table public.cm_personal_profiles add constraint cm_personal_profiles_title_owner_fk foreign key(tenant_id,job_title_id) references public.cm_job_titles(tenant_id,id);
alter table public.cm_team_members add constraint cm_team_members_team_owner_fk foreign key(tenant_id,team_id) references public.cm_teams(tenant_id,id) on delete cascade;
alter table public.cm_team_members add constraint cm_team_members_profile_owner_fk foreign key(tenant_id,profile_id) references public.cm_profiles(tenant_id,id) on delete cascade;
alter table public.cm_team_products add constraint cm_team_products_team_owner_fk foreign key(tenant_id,team_id) references public.cm_teams(tenant_id,id) on delete cascade;
alter table public.cm_commission_rules add constraint cm_commission_rules_team_owner_fk foreign key(tenant_id,team_id) references public.cm_teams(tenant_id,id) on delete cascade;
alter table public.cm_demonstrations add constraint cm_demonstrations_lead_owner_fk foreign key(tenant_id,lead_id) references public.cm_leads(tenant_id,id) on delete cascade;
alter table public.cm_demonstrations add constraint cm_demonstrations_sdr_owner_fk foreign key(tenant_id,sdr_id) references public.cm_profiles(tenant_id,id) on delete set null (sdr_id);
alter table public.cm_demonstrations add constraint cm_demonstrations_closer_owner_fk foreign key(tenant_id,closer_id) references public.cm_profiles(tenant_id,id) on delete set null (closer_id);
alter table public.cm_reschedule_logs add constraint cm_reschedule_logs_demo_owner_fk foreign key(tenant_id,demonstration_id) references public.cm_demonstrations(tenant_id,id) on delete cascade;
alter table public.cm_reschedule_logs add constraint cm_reschedule_logs_actor_owner_fk foreign key(tenant_id,actor_id) references public.cm_profiles(tenant_id,id) on delete set null (actor_id);
alter table public.cm_sales_commissions add constraint cm_sales_commissions_demo_owner_fk foreign key(tenant_id,demonstration_id) references public.cm_demonstrations(tenant_id,id) on delete cascade;
alter table public.cm_proposals add constraint cm_proposals_creator_owner_fk foreign key(tenant_id,created_by) references public.cm_profiles(tenant_id,id);
alter table public.cm_proposal_catalog add constraint cm_proposal_catalog_creator_owner_fk foreign key(tenant_id,created_by) references public.cm_profiles(tenant_id,id);

-- Ownership cannot change after creation, including through upsert.
create function public.cm_preserve_tenant_owner() returns trigger
language plpgsql security invoker set search_path=pg_catalog as $$
begin
  if new.tenant_id is distinct from old.tenant_id then
    raise exception 'Tenant ownership cannot change';
  end if;
  return new;
end $$;
revoke all on function public.cm_preserve_tenant_owner() from public, anon, authenticated;
grant execute on function public.cm_preserve_tenant_owner() to service_role;
do $$
declare t text;
begin
  foreach t in array array['cm_tenant_states','cm_profiles','cm_invites','cm_audit','cm_documents','cm_job_titles','cm_personal_profiles','cm_teams','cm_team_members','cm_team_products','cm_commission_rules','cm_leads','cm_demonstrations','cm_reschedule_logs','cm_sales_commissions','cm_webhook_logs','cm_proposal_catalog','cm_proposals'] loop
    execute format('create trigger cm_tenant_owner_immutable before update on public.%I for each row execute function public.cm_preserve_tenant_owner()',t);
  end loop;
end $$;

-- Provision a genuinely empty state for newly created organizations.
create function public.cm_seed_tenant_state() returns trigger
language plpgsql security invoker set search_path=pg_catalog as $$
begin
  insert into public.cm_tenant_states(tenant_id,data) values(new.id,
    '{"companies":[],"products":[],"users":[],"contracts":[],"invoices":[],"goals":[],"extraCommissions":[],"commissionPayments":{},"commissionPaymentDetails":{},"commissionEdits":{},"commissionHistory":[]}'::jsonb);
  return new;
end $$;
revoke all on function public.cm_seed_tenant_state() from public, anon, authenticated;
grant execute on function public.cm_seed_tenant_state() to service_role;
create trigger cm_seed_tenant_state after insert on public.cm_tenants for each row execute function public.cm_seed_tenant_state();

-- The existing server-only settings RPC derives ownership from the profile.
create or replace function public.cm_update_personal_profile(person_id uuid, fields jsonb)
returns void language plpgsql security invoker set search_path=public as $$
declare owner_tenant uuid;
begin
 select tenant_id into strict owner_tenant from public.cm_profiles where id=person_id and active;
 insert into public.cm_personal_profiles(profile_id,tenant_id,full_name,cpf,contact_email,phone,job_title_id,bank_name,bank_agency,bank_account,bank_holder,pix_key)
 values(person_id,owner_tenant,fields->>'full_name',fields->>'cpf',fields->>'contact_email',fields->>'phone',nullif(fields->>'job_title_id','')::uuid,fields->>'bank_name',fields->>'bank_agency',fields->>'bank_account',fields->>'bank_holder',fields->>'pix_key')
 on conflict(profile_id) do update set full_name=excluded.full_name,cpf=excluded.cpf,contact_email=excluded.contact_email,phone=excluded.phone,job_title_id=excluded.job_title_id,bank_name=excluded.bank_name,bank_agency=excluded.bank_agency,bank_account=excluded.bank_account,bank_holder=excluded.bank_holder,pix_key=excluded.pix_key,updated_at=now();
 update public.cm_profiles set name=fields->>'full_name' where id=person_id and tenant_id=owner_tenant;
end $$;
revoke all on function public.cm_update_personal_profile(uuid,jsonb) from public, anon, authenticated;
grant execute on function public.cm_update_personal_profile(uuid,jsonb) to service_role;

commit;
