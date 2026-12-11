-- Isolated PostgreSQL regression fixture. Run only in a test database/session.
-- The runner substitutes the actual routine, with every public reference
-- mapped to pg_temp. The fixture never reads or writes application records.
begin;
create temp table cm_profiles(id uuid primary key, tenant_id uuid not null, active boolean not null, auth_id uuid, role text not null, modules text[], all_companies boolean not null, companies text[]);
create temp table cm_tenants(id uuid primary key, active boolean not null);
create temp table cm_teams(id uuid primary key, tenant_id uuid not null, company_id text not null, active boolean not null);
create temp table cm_tenant_states(tenant_id uuid primary key, data jsonb not null);
create temp table cm_team_products(tenant_id uuid not null, team_id uuid not null, product_id text not null check(product_id <> 'fixture-insert-failure'), unique(team_id,product_id));
create temp table cm_audit(tenant_id uuid, actor uuid, action text, target_type text, target_id uuid, target_tenant_id uuid);
create temp table fixture_results(test text primary key, passed boolean not null);

-- FUNCTION_UNDER_TEST

do $$
declare
  tenant_one uuid := '10000000-0000-4000-8000-000000000001';
  tenant_two uuid := '10000000-0000-4000-8000-000000000002';
  actor_one uuid := '20000000-0000-4000-8000-000000000001';
  team_one uuid := '30000000-0000-4000-8000-000000000001';
  team_two uuid := '30000000-0000-4000-8000-000000000002';
  before_audit bigint;
begin
  insert into pg_temp.cm_tenants values (tenant_one,true),(tenant_two,true);
  insert into pg_temp.cm_profiles values (actor_one,tenant_one,true,actor_one,'Administrador',array['Produtos e regras'],false,array['company-one']);
  insert into pg_temp.cm_teams values (team_one,tenant_one,'company-one',true),(team_two,tenant_two,'company-two',true);
  insert into pg_temp.cm_tenant_states values (tenant_one,'{"products":[{"id":"plan","company":"company-one"},{"id":"module","company":"company-one"},{"id":"retired","company":"company-one","archived":true},{"id":"fixture-insert-failure","company":"company-one"}]}'),(tenant_two,'{"products":[{"id":"other-plan","company":"company-two"}]}');
  insert into pg_temp.cm_team_products values (tenant_one,team_one,'plan'),(tenant_two,team_two,'other-plan');
  perform pg_temp.cm_replace_team_products(actor_one,tenant_one,team_one,array['plan','module']);
  if (select count(*) from pg_temp.cm_team_products where team_id=team_one)<>2 then raise exception 'Fixture: expected two links'; end if;
  insert into pg_temp.fixture_results values ('link plan and additional module',true);
  perform pg_temp.cm_replace_team_products(actor_one,tenant_one,team_one,array['module']);
  if (select array_agg(product_id) from pg_temp.cm_team_products where team_id=team_one) is distinct from array['module'] then raise exception 'Fixture: replacement incorrect'; end if;
  insert into pg_temp.fixture_results values ('replace product selection',true);
  select count(*) into before_audit from pg_temp.cm_audit;
  begin
    perform pg_temp.cm_replace_team_products(actor_one,tenant_one,team_one,array['retired']);
    raise exception 'Fixture: archived product accepted';
  exception when raise_exception then
    if sqlerrm <> 'Item não autorizado ou arquivado' then raise; end if;
  end;
  if (select array_agg(product_id) from pg_temp.cm_team_products where team_id=team_one) is distinct from array['module'] then raise exception 'Fixture: invalid selection changed links'; end if;
  insert into pg_temp.fixture_results values ('archived product rejected',true);
  begin
    perform pg_temp.cm_replace_team_products(actor_one,tenant_one,team_one,array['fixture-insert-failure']);
    raise exception 'Fixture: expected check constraint';
  exception when check_violation then null;
  end;
  if (select array_agg(product_id) from pg_temp.cm_team_products where team_id=team_one) is distinct from array['module'] or (select count(*) from pg_temp.cm_audit)<>before_audit then raise exception 'Fixture: failed transaction modified links or audit'; end if;
  insert into pg_temp.fixture_results values ('failed insertion preserves links and audit',true);
  perform pg_temp.cm_replace_team_products(actor_one,tenant_one,team_one,array[]::text[]);
  if exists(select 1 from pg_temp.cm_team_products where team_id=team_one) then raise exception 'Fixture: explicit empty selection failed'; end if;
  insert into pg_temp.fixture_results values ('explicit empty selection',true);
  if (select array_agg(product_id) from pg_temp.cm_team_products where team_id=team_two) is distinct from array['other-plan'] then raise exception 'Fixture: unrelated team changed'; end if;
  if (select count(*) from pg_temp.cm_audit) <> 3 then raise exception 'Fixture: expected three audited successful writes'; end if;
  insert into pg_temp.fixture_results values ('unrelated team preserved',true),('successful changes audited',true);
end $$;
select test,passed from pg_temp.fixture_results order by test;
rollback;
