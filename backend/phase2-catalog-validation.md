# Phase 2.01 — Catalog mapping

The operational product in `cm_tenant_states.data.products` owns the sales price, setup, billing nature and archived state. Proposal records retain their own commercial terms and the existing catalog UUID. A proposal-only legacy item remains accessible until deliberately linked to an operational product; matching prices are not enough to identify it. New proposal selections capture product ID and version where available. Products without a base price cannot be added to a proposal until a price is configured.

Homologation inventory: three operational products, five legacy proposal items and two proposals in one test company. No automatic links were inferred or written. New catalog entries use a read-only projection over the authenticated company's products. A legacy link requires both Proposals and Products permissions and is unique per tenant/company/product. The brand remains independent.

Validate by linking a legacy item to a deliberately selected product, changing the operational base price, and confirming that only new selections use it. Reopen an earlier proposal and confirm its saved amount, description, and commercial terms remain unchanged. Check a second organization and verify that its catalog stays isolated. A legacy item may be reviewed individually; there is no destructive migration or financial recalculation.
