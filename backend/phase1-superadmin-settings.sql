-- Additive administrative metadata; never changes operational or financial history.
begin;
alter table public.cm_tenants add column if not exists admin_settings jsonb not null default '{}'::jsonb;
alter table public.cm_tenants add column if not exists admin_logo text;
alter table public.cm_audit add column if not exists admin_details jsonb;
alter table public.cm_tenants add constraint cm_tenants_admin_settings_object check (jsonb_typeof(admin_settings)='object');
alter table public.cm_tenants add constraint cm_tenants_admin_logo_size check (admin_logo is null or (length(admin_logo)<=2796230 and left(admin_logo,22)='data:image/png;base64,'));
commit;
