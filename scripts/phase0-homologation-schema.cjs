// Generate the Phase 0 baseline only. Does not connect to any database.
// Apply ONLY to a new, empty homologation project. Never apply to production.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.join(__dirname, '..', 'backend');
const files = [
  'schema.sql', 'seller-portal.sql', 'developer-role.sql', 'invite-attempts.sql',
  'portal-documents.sql', 'personal-settings.sql', 'saas-tenants-teams.sql',
  'demonstrations.sql', 'demo-scheduling.sql', 'proposals.sql', 'proposal-permissions.sql',
];
const sections = files.map(file => {
  let sql = fs.readFileSync(path.join(root, file), 'utf8');
  // The original demonstrations migration has legacy direct client grants.
  // Keep the structure, but do not introduce permissive access in homologation.
  if (file === 'demonstrations.sql') {
    const marker = '-- 6. Configuração de RLS e Permissões Seguras';
    assert(sql.includes(marker), 'Review legacy demonstrations migration before continuing');
    sql = sql.slice(0, sql.indexOf(marker));
  }
  // Use a single atomic baseline transaction rather than nested transactions.
  sql = sql.replace(/^\s*(begin|commit);\s*$/gmi, '');
  return `\n-- Source: ${file}\n${sql}`;
});
const tables = ['cm_profiles','cm_invites','cm_state','cm_audit','cm_documents',
  'cm_job_titles','cm_personal_profiles','cm_tenants','cm_teams','cm_team_members',
  'cm_team_products','cm_commission_rules','cm_leads','cm_demonstrations',
  'cm_reschedule_logs','cm_sales_commissions','cm_webhook_logs','cm_proposal_catalog','cm_proposals'];
const qualified = tables.map(t => `public.${t}`);
const protect = qualified.map(t => `alter table ${t} enable row level security;\n` +
  `drop policy if exists server_only on ${t};\n` +
  `create policy server_only on ${t} for all to anon, authenticated using (false) with check (false);`).join('\n');
const sql = `begin;\n${sections.join('\n')}\n-- Restrict all application tables to server-side access.\n${protect}\n` +
  `revoke all on ${qualified.join(',')} from public, anon, authenticated;\n` +
  `grant select,insert,update,delete on ${qualified.join(',')} to service_role;\n` +
  `revoke all on sequence public.cm_audit_id_seq from public, anon, authenticated;\n` +
  `grant usage,select on sequence public.cm_audit_id_seq to service_role;\ncommit;\n`;
assert(!/using\s*\(true\)/i.test(sql), 'Permissive policy detected; review before applying');
process.stdout.write(sql);
