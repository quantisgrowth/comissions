# Fase 2.03 — Consistência comercial

## Alterações locais
- A regra padrão continua no produto; a exceção do time é aplicada apenas ao papel comercial exato do vendedor responsável. Desenvolvimento e parceiro conservam suas taxas independentes.
- A união das autorizações considera cada time ativo: um time sem restrições libera os itens da própria empresa. Uma consulta malsucedida não é tratada como ausência de restrições.
- Regras duplicadas, conflitantes e percentuais acumulados superiores a 100% são rejeitados. Regras de vendas anteriores não são recalculadas; a correção do mesmo produto em um rascunho mantém o snapshot original.
- Vínculos do time: substituição transacional em `phase2-team-catalog-atomic.sql`, com auditoria no mesmo commit, validação de empresa e itens ativos, e função executável apenas pelo servidor. O adaptador deriva organização e ator da sessão. A operação não deve ser publicada antes de aplicar e validar o SQL no ambiente isolado.

## Homologação pendente
**Evidência — 26/11/2026:** rotina testada no PostgreSQL de homologação em tabelas temporárias e dados exclusivamente fictícios, com `ROLLBACK`. Sete cenários aprovados: inclusão de plano/módulo, substituição, item arquivado rejeitado, falha de inserção preservando vínculos/auditoria, seleção vazia explícita, preservação de outro time e auditoria das operações bem-sucedidas. O teste não instala a rotina em `public` nem valida as permissões reais da API. Após execução, consulta confirmou rotina ainda ausente em `public` e nenhuma tabela de teste permanente. Para reproduzir o SQL isolado, utilizar `node scripts/build-phase2-atomic-test.cjs`.

1. Aplicar a rotina SQL em ambiente isolado e confirmar que um erro na substituição preserva os vínculos anteriores e que a lista vazia só é gravada quando solicitada explicitamente.
2. Publicar API e interface como uma entrega coordenada. Não disponibilizar prévia de comissão nova enquanto o servidor usa a política antiga.
3. Conferir vendas com plano e módulo, dois times, papéis distintos, comissões complementares e alterações de preço/regra após a venda.
4. Comparar totais históricos de contratos, recebíveis e comissões; validar teste de regressão dos módulos da API principal. Nenhuma publicação em produção até aceite.
