-- Additive schema for demonstration settings and commercial items.
begin;

alter table public.cm_leads
  add column if not exists contact_role text,
  add column if not exists cnpj text;

alter table public.cm_demonstrations
  add column if not exists commercial_items jsonb,
  add column if not exists schedule_details jsonb;

alter table public.cm_reschedule_logs
  add column if not exists reason_category text;

create table if not exists public.cm_demo_categories (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.cm_tenants(id),
  company_id text not null,
  kind text not null check (kind in (
    'segment', 'role', 'origin', 'meeting_type', 'channel', 'loss', 'reschedule', 'no_show'
  )),
  name text not null,
  normalized text not null,
  source_default text,
  active boolean not null default true,
  sort_order integer not null default 999 check (sort_order between 0 and 9999),
  previous_names text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, company_id, kind, normalized)
);

create table if not exists public.cm_demo_settings (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.cm_tenants(id),
  company_id text not null,
  rules jsonb not null default '{}'::jsonb check (jsonb_typeof(rules) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, company_id)
);

alter table public.cm_demo_categories enable row level security;
alter table public.cm_demo_settings enable row level security;
revoke all on public.cm_demo_categories, public.cm_demo_settings from public, anon, authenticated;
grant select, insert, update, delete on public.cm_demo_categories, public.cm_demo_settings to service_role;

commit;
