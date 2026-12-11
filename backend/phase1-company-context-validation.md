# Fase 1 — Contexto da empresa e preparação de identidade/integrações

- O cadastro no SuperAdmin representa um tenant. A primeira empresa operacional usa o UUID do tenant como identificador estável; empresas legadas não são substituídas.
- O SQL `phase1-company-context.sql` provisiona novas organizações e preenche exclusivamente estados vazios, sem dados financeiros. Alteração do nome cadastral sincroniza somente a empresa provisionada; versões incrementam para evitar sobrescrita de alterações concorrentes.
- Na interface, uma única empresa autorizada é selecionada automaticamente; com várias, o contexto selecionado é preservado enquanto autorizado. A seleção nunca amplia as permissões do perfil.

## Contrato de evolução (1.09)

Na Fase 8, preferir configuração de identidade indexada por `(tenant_id, company_id)` com logotipo, nome de exibição, cores e favicon opcionais. A identidade padrão é Comissions. O cadastro cadastral e os identificadores continuam independentes do tema. Armazenamento de logos deverá manter isolamento por organização.

Na Fase 5.1, conexão financeira por `(tenant_id, company_id, provider, environment)`. Metadados de status e identificador externo separados das credenciais; credenciais exclusivamente no servidor, nunca no estado JSON ou em respostas do navegador. Identificadores de cobranças e eventos externos não substituirão IDs históricos. Permitir Asaas como primeiro provedor, sem vincular o modelo financeiro exclusivamente a ele.

Não criar tabelas ou campos de integração e identidade prematuramente: implementar com as respectivas fases, após homologação das regras e política de proteção de dados.

## Homologação

1. Conferir contagem de empresas e digest de dados sem `companies` antes/depois da aplicação.
2. Comparar digest integral da organização legada; deve permanecer idêntico.
3. Validar criação e edição cadastral com organização de teste, sem modificar registros históricos.
4. Entrar como administrador convidado; conferir dropdown e cabeçalho. Atualizar a página e confirmar seleção.
5. Em organização com várias empresas, conferir opção consolidada e seleção preservada ao atualizar.
6. Não publicar em produção antes de backup, homologação e autorização expressa.
