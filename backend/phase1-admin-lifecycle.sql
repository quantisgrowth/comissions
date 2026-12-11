-- Additive lifecycle and audit changes; apply to homologation only first.
begin;
alter table public.cm_audit add column target_type text;
alter table public.cm_audit add column target_id uuid;
alter table public.cm_audit add column target_tenant_id uuid;

-- A profile row serializes issuance. The prior valid link is revoked only
-- in the same transaction that creates the new link and records its audit.
create function public.cm_issue_profile_invite(p_actor uuid,p_target uuid,p_token_hash text,p_expires timestamptz,p_action text)
returns void language plpgsql security invoker set search_path='' as $$
declare actor_row public.cm_profiles%rowtype; target_row public.cm_profiles%rowtype;
begin
 select * into actor_row from public.cm_profiles where id=p_actor and active and role='Administrador' and auth_id is not null;
 if not found or not exists(select 1 from public.cm_tenants where id=actor_row.tenant_id and active) then raise exception 'Administrador indisponível'; end if;
 select * into target_row from public.cm_profiles where id=p_target for update;
 if not found or not target_row.active or target_row.auth_id is not null or target_row.is_superadmin then raise exception 'Perfil indisponível para convite'; end if;
 if not exists(select 1 from public.cm_tenants where id=target_row.tenant_id and active) then raise exception 'Organização indisponível'; end if;
 if p_action is null or p_action not in ('invite','invite-renew','admin-tenant-owner-invite') then raise exception 'Ação inválida'; end if;
 if p_action='admin-tenant-owner-invite' then
  if not actor_row.is_superadmin or target_row.role<>'Administrador' then raise exception 'Convite administrativo não autorizado'; end if;
 elsif actor_row.tenant_id<>target_row.tenant_id then raise exception 'Organização não autorizada'; end if;
 if p_token_hash is null or p_token_hash !~ '^[a-f0-9]{64}$' or p_expires is null or p_expires<=now() or p_expires>now()+interval '25 hours' then raise exception 'Convite inválido'; end if;
 if exists(select 1 from public.cm_invites where profile_id=p_target and status='processing') then raise exception 'Aguarde a ativação em andamento'; end if;
 update public.cm_invites set status='revoked' where profile_id=p_target and tenant_id=target_row.tenant_id and status='pending';
 if exists(select 1 from public.cm_invites where profile_id=p_target and status='processing') then raise exception 'Aguarde a ativação em andamento'; end if;
 insert into public.cm_invites(tenant_id,profile_id,token_hash,expires_at,created_by) values(target_row.tenant_id,p_target,p_token_hash,p_expires,p_actor);
 insert into public.cm_audit(tenant_id,actor,action,target_type,target_id,target_tenant_id) values(actor_row.tenant_id,p_actor,p_action,'profile',p_target,target_row.tenant_id);
end $$;
revoke all on function public.cm_issue_profile_invite(uuid,uuid,text,timestamptz,text) from public,anon,authenticated;
grant execute on function public.cm_issue_profile_invite(uuid,uuid,text,timestamptz,text) to service_role;

-- Once Auth creates the identity, linking the existing profile, marking the
-- claimed invitation accepted and recording the audit are one transaction.
create function public.cm_finalize_profile_activation(p_token_hash text,p_auth_id uuid,p_attempt integer)
returns uuid language plpgsql security invoker set search_path='' as $$
declare i public.cm_invites%rowtype; p public.cm_profiles%rowtype;
begin
 select * into i from public.cm_invites where token_hash=p_token_hash and status='processing' and attempts=p_attempt for update;
 if not found then raise exception 'Convite indisponível'; end if;
 select * into p from public.cm_profiles where id=i.profile_id and tenant_id=i.tenant_id for update;
 if not found or not p.active or p.auth_id is not null or p.is_superadmin then raise exception 'Perfil indisponível'; end if;
 if not exists(select 1 from public.cm_tenants where id=i.tenant_id and active) then raise exception 'Organização indisponível'; end if;
 -- The caller obtained the identity from Auth Admin createUser; its FK
 -- verifies existence. No direct grant to the protected auth.users table.
 if p_auth_id is null then raise exception 'Identidade indisponível'; end if;
 update public.cm_profiles set auth_id=p_auth_id where id=p.id and tenant_id=i.tenant_id;
 update public.cm_invites set status='accepted',used_at=now() where token_hash=p_token_hash;
 insert into public.cm_audit(tenant_id,actor,action,target_type,target_id,target_tenant_id) values(i.tenant_id,p.id,'invite-accept','profile',p.id,i.tenant_id);
 return p.id;
end $$;
revoke all on function public.cm_finalize_profile_activation(text,uuid,integer) from public,anon,authenticated;
grant execute on function public.cm_finalize_profile_activation(text,uuid,integer) to service_role;
commit;
