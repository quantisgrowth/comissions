# Fase 1.03 — autorização de módulos e perfis

Data: 20/11/2026. Alterações locais e adequação de restrição no banco de homologação, sem publicação. A estrutura de separação por organização da etapa 1.02 já está na homologação. A nova API ainda não está publicada.

## Matriz de acesso

| Área | Administrador da organização | Gestor | Vendedor / colaborador / desenvolvedor |
|---|---|---|---|
| Visão geral, Empresas, Metas | Organização atual | Empresa autorizada e módulo concedido | Empresa autorizada e módulo concedido, visualização restrita |
| Demonstrações | Organização atual | Empresa autorizada + módulo | Próprias demonstrações + módulo |
| Contratos / documentos | Organização atual | Empresa autorizada + módulo | Próprio contrato + módulo; edição conforme etapa e perfil |
| Recebíveis / comissões | Organização atual; regras financeiras vigentes | Empresa autorizada + módulo e regras financeiras vigentes | Próprios dados, conforme módulo; não confirma pagamentos |
| Produtos, times e regras | Organização atual | Empresa autorizada + Produtos e regras para gerenciar | Consulta a vínculos próprios e produtos autorizados, conforme módulos |
| Propostas | Organização atual | Empresa autorizada + Propostas | Próprias propostas + Propostas |
| Automações | Organização atual | Automações concedido explicitamente | Não permitido |
| Usuários e acessos | Organização atual | Não permitido | Não permitido |
| Configurações pessoais | Próprio perfil; administra cargos | Próprio perfil | Próprio perfil |
| SuperAdmin | Somente perfil com autorização explícita de plataforma | Não permitido | Não permitido |

O identificador da organização é obtido do perfil retornado pela autenticação, nunca do corpo da requisição. O estado financeiro é acessado através de `cm_tenant_states`; `cm_state` permanece como histórico de pré-migração. A versão do estado permanece independente por organização. As consultas e escritas nos módulos usam a mesma fronteira de acesso. Novos caminhos de arquivos incluem a organização, preservando caminhos antigos e verificando os metadados dos documentos.

## Validação local

As 19 suítes de `checks/` passaram em 20/11/2026; `git diff --check` também passou. Empregam dados fictícios e verificam cálculos, contratos, recebíveis, comissões, propostas, demonstrações, convites, documentos, equipes, regras, configurações e separação organizacional. `checks/tenant-api.cjs` confirma que as duas APIs autenticadas carregam versões de estado e propostas independentes para duas organizações fictícias. Não foram utilizados dados de produção para esses testes.

## Evidência do banco de homologação

Migração `phase1_module_permissions` aplicada somente no projeto `xcrmszvoqhqgbbdfsbqv`. A restrição foi validada, passou a aceitar Automações; os 7 perfis foram preservados, sem novos acessos explícitos concedidos. A única linha de estado por organização continua idêntica ao snapshot original em conteúdo e versão. Consultoria de segurança do Supabase retornou zero alertas.

## Antes de publicar em homologação

- Restrição de módulos já aplicada e conferida em homologação (`phase1-module-permissions.sql`); não modifica permissões existentes.
- Concluir isolamento de DataCrazy, provisionamento e configuração do ambiente de API e arquivos privados. Validar acessos reais controlados em homologação, com identidades fictícias.
- Revisar alternativas de acesso direto do frontend e garantir que todas utilizem a API autenticada; revisar publicação do bundle, URLs e ambiente para não apontar à produção.
- Validar transações relacionadas aos vínculos de times e às mudanças de demonstrações/fechamento, sem risco de gravação parcial.
- Verificar matriz e regressão funcional em desktop e mobile, bem como a reconciliação dos históricos e situação do backup integral.

Nenhuma publicação, alteração de produção, exclusão de histórico ou migração de arquivos foi efetuada nesta etapa.

**Atualização da etapa 1.04 (20/11/2026):** as três APIs foram implantadas somente na homologação. A verificação de aceite autenticada ainda depende de identidades fictícias e testes de interface. Ver `phase1-integration-validation.md`.
