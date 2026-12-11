-- Prepare for isolated homologation; do not apply to production.
-- Replacing team links is one transaction: a failed insert cannot leave a team unrestricted.
begin;
create or replace function public.cm_replace_team_products(p_actor uuid,p_tenant uuid,p_team uuid,p_product_ids text[])
returns void language plpgsql security invoker set search_path='' as $$
declare actor_row public.cm_profiles%rowtype; team_row public.cm_teams%rowtype; state_data jsonb;
begin
  select * into actor_row from public.cm_profiles where id=p_actor and tenant_id=p_tenant and active and auth_id is not null;
  if not found or actor_row.role not in ('Administrador','Gestor') or (actor_row.role='Gestor' and not coalesce('Produtos e regras'=any(actor_row.modules),false)) then raise exception 'Sem permissão para gerenciar times'; end if;
  if not exists(select 1 from public.cm_tenants where id=p_tenant and active) then raise exception 'Organização indisponível'; end if;
  select * into team_row from public.cm_teams where id=p_team and tenant_id=p_tenant for update;
  if not found or not team_row.active or not (actor_row.all_companies or coalesce(team_row.company_id=any(actor_row.companies),false)) then raise exception 'Time não autorizado'; end if;
  if p_product_ids is null or cardinality(p_product_ids)>1000 or exists(select 1 from unnest(p_product_ids) x where x is null) or cardinality(p_product_ids)<>(select count(distinct x) from unnest(p_product_ids) x) then raise exception 'Lista de itens inválida'; end if;
  select data into strict state_data from public.cm_tenant_states where tenant_id=p_tenant for update;
  if exists(select 1 from unnest(p_product_ids) x where not exists(select 1 from jsonb_array_elements(state_data->'products') v where v->>'id'=x and v->>'company'=team_row.company_id and coalesce(v->>'archived','false')<>'true')) then raise exception 'Item não autorizado ou arquivado'; end if;
  delete from public.cm_team_products where tenant_id=p_tenant and team_id=p_team and not(product_id=any(p_product_ids));
  insert into public.cm_team_products(tenant_id,team_id,product_id) select p_tenant,p_team,x from unnest(p_product_ids) x on conflict(team_id,product_id) do nothing;
  insert into public.cm_audit(tenant_id,actor,action,target_type,target_id,target_tenant_id) values(p_tenant,p_actor,'team-products-set','team',p_team,p_tenant);
end $$;
revoke all on function public.cm_replace_team_products(uuid,uuid,uuid,text[]) from public,anon,authenticated;
grant execute on function public.cm_replace_team_products(uuid,uuid,uuid,text[]) to service_role;
commit;
