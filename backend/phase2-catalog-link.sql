-- Homologation first. Additive: no catalog, proposal or operational row is rewritten.
-- Prevent concurrent administrators from linking two legacy items to the same product.
create unique index if not exists cm_proposal_catalog_product_link_unique
  on public.cm_proposal_catalog(tenant_id, company, (data->>'productId'))
  where kind in ('plan','module') and nullif(data->>'productId','') is not null;
