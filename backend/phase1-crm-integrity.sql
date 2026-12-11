-- Homologation-only, additive. No historic row is removed or rewritten.
begin;
-- A duplicate pre-existing key must stop the migration for human reconciliation.
create unique index cm_demos_crm_deal_unique on public.cm_demonstrations(tenant_id,company_id,crm_deal_id) where crm_deal_id is not null;

create function public.cm_crm_reschedule(p_tenant uuid,p_company text,p_demo uuid,p_date timestamptz,p_reason text)
returns text language plpgsql security invoker set search_path='' as $$
declare d public.cm_demonstrations%rowtype;
begin
 select * into d from public.cm_demonstrations where id=p_demo and tenant_id=p_tenant and company_id=p_company for update;
 if not found then return 'not_found'; end if;
 if d.archived_at is not null then return 'ignored_archived'; end if;
 if d.status='fechado' then return 'ignored_closed'; end if;
 if p_date is null then raise exception 'Data inválida'; end if;
 if d.current_scheduled_date=p_date then return 'already_rescheduled'; end if;
 insert into public.cm_reschedule_logs(tenant_id,demonstration_id,previous_date,new_date,reason)
 values(p_tenant,p_demo,d.current_scheduled_date,p_date,left(coalesce(p_reason,'Remarcação via CRM DataCrazy'),2000));
 update public.cm_demonstrations set current_scheduled_date=p_date,first_scheduled_date=coalesce(d.first_scheduled_date,p_date),
 reschedule_count=coalesce(d.reschedule_count,0)+case when d.current_scheduled_date is null then 0 else 1 end,
 status='agendado',is_completed=false,updated_at=now() where id=p_demo and tenant_id=p_tenant;
 return 'rescheduled';
end $$;

create function public.cm_crm_close_sale(p_tenant uuid,p_company text,p_demo uuid,p_mrr numeric,p_setup numeric,p_sdr numeric,p_closer numeric)
returns text language plpgsql security invoker set search_path='' as $$
declare d public.cm_demonstrations%rowtype; completed timestamptz;
begin
 select * into d from public.cm_demonstrations where id=p_demo and tenant_id=p_tenant and company_id=p_company for update;
 if not found then return 'not_found'; end if;
 if d.archived_at is not null then return 'ignored_archived'; end if;
 if exists(select 1 from public.cm_sales_commissions c where c.tenant_id=p_tenant and c.demonstration_id=p_demo) then return 'already_won'; end if;
 if p_mrr is null or p_setup is null or p_sdr is null or p_closer is null or least(p_mrr,p_setup,p_sdr,p_closer)<0 or greatest(p_mrr,p_setup,p_sdr,p_closer)>9999999999.99 then raise exception 'Valor inválido'; end if;
 completed=coalesce(d.completed_date,now());
 insert into public.cm_sales_commissions(tenant_id,demonstration_id,deal_value_mrr,deal_value_setup,closed_date,sdr_commission_amount,closer_commission_amount,status_payment)
 values(p_tenant,p_demo,p_mrr,p_setup,now(),p_sdr,p_closer,'pendente');
 update public.cm_demonstrations set status='fechado',is_completed=true,completed_date=completed,
 cycle_days=case when d.first_scheduled_date is null then null else greatest(0,round(extract(epoch from completed-d.first_scheduled_date)/86400)::integer) end,
 deal_value_mrr=p_mrr,deal_value_setup=p_setup,updated_at=now() where id=p_demo and tenant_id=p_tenant;
 return 'won';
end $$;

revoke all on function public.cm_crm_reschedule(uuid,text,uuid,timestamptz,text) from public,anon,authenticated;
revoke all on function public.cm_crm_close_sale(uuid,text,uuid,numeric,numeric,numeric,numeric) from public,anon,authenticated;
grant execute on function public.cm_crm_reschedule(uuid,text,uuid,timestamptz,text) to service_role;
grant execute on function public.cm_crm_close_sale(uuid,text,uuid,numeric,numeric,numeric,numeric) to service_role;
commit;
