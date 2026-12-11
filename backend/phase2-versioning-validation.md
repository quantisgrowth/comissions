# Fase 2.04 — Versões e compatibilidade

## Implementação local

- Relatórios, portal, recebíveis, comissões e indicadores consultam a descrição contratada e o modo de cobrança registrado; o catálogo atual serve como fallback para registros legados incompletos.
- Mudanças nas condições comerciais do catálogo exigem incremento de versão. Arquivamento por si só não exige nova versão.
- Correção de rascunho/retorno, mantendo o produto, conserva nome, versão, política de comissão e duração da cobrança; os valores negociados podem ser corrigidos explicitamente. Cobranças equivalentes mantêm identificadores, e parcelas retiradas ficam arquivadas. Uma venda com recebimento confirmado não pode ser reconstruída por esse fluxo.
- Propostas existentes conservam preços, nomes e referências versionadas mesmo quando o catálogo é atualizado.

## Evidências locais

`checks/foundation.cjs` cobre reajuste de catálogo, duração fixa, identificação de recebíveis, arquivamento de parcelas e versionamento. `checks/proposals.cjs` cobre preservação de proposta após alteração de preço, nome e versão. Os 23 scripts de regressão foram executados com sucesso; `git diff --check` sem erros.

## Pendência para aceite

Validar conjuntamente as etapas 2.02–2.04 com banco isolado, frontend e backend correspondentes: criar proposta e venda de teste, atualizar catálogo, corrigir rascunho, aprovar, verificar recebíveis e comissões, confrontar histórico e repetir com outro tenant. Não executar operações em produção. Esta entrega local não confirma publicação nem aceite de homologação.
