-- Homologation-only preparation. Apply after phase1-tenant-boundary.sql.
-- No profile or existing permission is updated by this script.
begin;
alter table public.cm_profiles drop constraint cm_profiles_modules_check;
alter table public.cm_profiles add constraint cm_profiles_modules_check check (
  modules <@ array['Visão geral','Empresas','Demonstrações','Contratos','Recebíveis','Comissões','Produtos e regras','Metas','Automações','Propostas','Usuários e acessos']::text[]
);
commit;
