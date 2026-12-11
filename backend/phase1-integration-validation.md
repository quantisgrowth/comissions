# Fase 1.04 — proteção de dados e integrações

Data: 20/11/2026. Projeto de homologação `xcrmszvoqhqgbbdfsbqv`. Nenhuma alteração no projeto de produção, no CRM de produção ou no GitHub Pages.

## Implementação

- `comissions-api` e `proposals-api` consultam o Supabase através do contexto da organização autenticada. Os módulos web de equipes, demonstrações, automações e retaguarda não usam mais a Data API direta como alternativa à autorização do servidor.
- `comissions-crm-webhook` é um endpoint separado, com uma conexão configurada no servidor para cada empresa. A configuração `DATACRAZY_CONNECTIONS_JSON` contém registros `tenantId`, `companyId`, `secretHash` e `active`, nunca incluídos no frontend. A credencial do CRM deve ser inédita, guardada no gerenciador de segredos e cadastrada exclusivamente no ambiente correspondente. Sem configuração válida a integração não processa eventos.
- O `deal_id` identifica o negócio no escopo da organização e da empresa. Leads e responsáveis são buscados nesse escopo; somente responsáveis ativos e autorizados são vinculados. O histórico operacional antigo é preservado. Novos logs guardam metadados mínimos; a interface não recebe payloads brutos.
- O simulador de Automações é um validador local de formato, sem envio de eventos. A documentação antiga foi atualizada no fonte; cópias e PDFs históricos não devem ser redistribuídos antes de revisão. A credencial anteriormente publicada deverá ser substituída no corte coordenado de produção, que ainda não foi autorizado.
- Migração `phase1_crm_integrity`: índice único de negócio CRM por organização/empresa e rotinas transacionais privadas de reagendamento e fechamento. A rotina de fechamento não sobrescreve comissões já registradas, inclusive pagas. Os eventos repetidos de reagendamento não duplicam o histórico. Ambas as rotinas usam privilégios do chamador, com execução apenas por `service_role`.
- Portal e retaguarda têm configuração pública de ambiente compartilhada; a construção de homologação usa a URL e a chave publicável do projeto de teste, com sessões separadas das sessões de produção. O servidor local aceita apenas o artefato de homologação e escuta em loopback.
- `backend/bundled.ts` deixou de manter uma cópia desatualizada da API: agora importa a entrada modular.

## Evidências de homologação

| Item | Resultado |
|---|---|
| Edge Functions | `comissions-api`, `proposals-api`, `comissions-crm-webhook` — ativas, versão 1 |
| Índice de negócio CRM | Validado, uma definição única |
| Rotinas transacionais | 2, sem execução direta por anon/authenticated |
| Demonstrações / comissões CRM históricas | 13 / 1, antes e depois |
| Perfis | 7, preservados |
| Estado financeiro | Conteúdo e versão idênticos ao snapshot original |
| Storage | 2 buckets privados, zero objetos restaurados (não equivale a backup integral) |
| Auth | Zero contas, preservado o isolamento de dados fictícios |
| Verificador de segurança | Zero alertas |

Teste SQL com dados inteiramente fictícios, dentro de transação revertida: criação de negócio, reagendamento, reenvio sem duplicar o histórico, fechamento, pagamento fictício e reenvio sem alterar o pagamento. Ao reverter a transação, as contagens retornaram a 13 demonstrações e 1 comissão.

21 suítes de validação local passaram, incluindo entrada CRM por duas conexões fictícias, regras financeiras, permissões e construção isolada. Artefato real de homologação gerado em `output/homologation-preview-20261120`. O servidor não pôde escutar em `127.0.0.1:8000` devido à restrição de permissão do ambiente de execução. Para testar o portal, iniciar localmente:

```sh
COMISSIONS_DIST_DIR=output/homologation-preview-20261120 node server.cjs
```

## Pendente para aceite

- Provisionar identidades Auth fictícias em homologação e vincular os perfis, validar login, recuperação e convites, módulos e fluxos financeiros com usuários de teste. Não reutilizar contas nem senhas de produção.
- Configurar uma credencial nova de CRM exclusivamente em homologação no armazenamento protegido do servidor e uma automação de teste separada no DataCrazy; confirmar os eventos e o histórico por meio da API implantada, sem acionar a operação real.
- Enviar documentos e fotos fictícios pelos fluxos privados, confirmar integração funcional e preservação dos caminhos históricos. Testar desktop e mobile.
- Concluir a restauração integral de Auth e Storage/backup antes de qualquer corte de produção. A troca de credencial de produção, a publicação do frontend e a mudança no CRM ocorrerão somente com aprovação e plano de retorno.

Fases 1.03/1.04 ficam em testes, não entregues em produção.

**Atualização 20/11/2026 — etapa 1.05:** as duas identidades Auth de teste já estão vinculadas a perfis distintos. A API principal foi atualizada para versão 2; consulte `phase1-admin-lifecycle-validation.md` para o novo resultado de reconciliação e os requisitos restantes de teste funcional.
