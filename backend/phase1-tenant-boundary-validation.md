# Phase 1 — tenant boundary validation (homologation)

## Scope

- Migration `phase1_tenant_boundary` applied to the separate homologation project on 2026-11-19, after explicit approval.
- Production remains untouched. Do not apply this migration to production without a separately approved recovery and cutover plan.
- The legacy `cm_state` remains the pre-cutover checkpoint; the new `cm_tenant_states` holds the same snapshot and version for the initial organization.

## Verified

- Exact JSON, version and timestamp equality between the legacy and new financial snapshots.
- All existing profiles assigned to an organization without creating or removing profiles.
- 16 validated compound ownership foreign keys and 18 enabled ownership guards.
- RLS enabled on all 20 application tables; zero direct client-level table grants.
- Security advisor returned no lints at the time of validation.
- Reconciliation of the new table matched the baseline financial totals and record counts; the previously documented unlinked CRM commission was preserved without creating new orphaned relationships.
- Local tenant-boundary and financial parity checks passed. The adapter has not yet been connected to the authenticated production request handlers.

## Next steps

1. Integrate the tenant-scoped server adapter with authenticated financial and commercial routes, maintaining legacy functionality in the separate production deployment.
2. Apply consistent module/role authorization and scope all document path operations, invitations and settings to their validated owners.
3. Review the platform-admin provisioning path and CRM integration authentication separately; do not expose the tenant migration to runtime traffic until the end-to-end tests are complete.
4. Run regression and reconciliation checks in homologation, then obtain explicit approval for the production cutover only after the required recovery procedure is available.

The ClickUp connector reached its daily limit after the migration; the task update is pending. This note records the verified checkpoint independently from ClickUp.
