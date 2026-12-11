# Fase 1.05 e 1.06 — gestão de acessos e reconciliação

Data: 20/11/2026. Ambiente isolado `xcrmszvoqhqgbbdfsbqv`. Produção não modificada.

## Desenvolvimento da etapa 1.05

- As contas de teste de Administrador e SuperAdmin foram associadas a perfis existentes e distintos, sem alterar os IDs dos perfis nem os vínculos financeiros.
- A emissão e renovação do convite passaram a usar uma transação privada que revoga o convite anterior, cria o novo e registra a auditoria. A ativação também vincula o perfil, registra o aceite e a auditoria na mesma transação após a criação da identidade pela API oficial de Auth.
- A confirmação de uma ativação com falha de comunicação é reconciliada antes de qualquer compensação, evitando remover uma identidade já vinculada. A senha e o token original nunca são gravados na auditoria.
- Administração da plataforma permanece separada dos administradores das organizações; perfis SuperAdmin não são editáveis, copiáveis ou convidáveis pela tela de usuários da organização. O painel da plataforma impede desativar sua organização de administração. Os convites de proprietários preservam funções existentes.
- Auditoria administrativa ganha referência ao registro e à organização afetados. Gravações de organização e perfil retornam um aviso se a auditoria posterior não puder ser registrada; convites e ativação são atômicos.

## Verificações realizadas

Migração `phase1_admin_lifecycle`, exclusivamente em homologação: duas rotinas de execução privada com privilégios do chamador, sem acesso direto de anon/authenticated. API `comissions-api` ativa na versão 2; Propostas e CRM permanecem na versão 1. A validação SQL com o papel de serviço criou organização fictícia e estado vazio, emitiu dois convites, confirmou um pendente, um revogado e duas entradas de auditoria. Após rollback, retornou ao inventário original de 7 perfis, 1 estado e 135 entradas de auditoria. Nenhuma conta Auth foi criada pelo teste SQL.

21 suítes locais aprovadas. Testes adicionais de ativação simulam perda da resposta após commit e falha de finalização antes do commit; confirmam preservação da identidade já vinculada e recuperação do convite em caso de falha. Pacote web atualizado em `output/homologation-preview-20261120-phase105`. Os dois arquivos JS alterados foram sincronizados ao artefato local já servido (`output/homologation-preview-20261120`), mantendo a configuração de homologação e sem exigir reinício do servidor.

## Etapa 1.06 — reconciliação de homologação

| Indicador | Resultado |
|---|---:|
| Organizações | 1 |
| Perfis / identidades Auth vinculadas | 7 / 2 |
| Contratos | 8 |
| Recebíveis | 101 |
| Valor nominal dos recebíveis | R$ 47.882,88 |
| Recebidos | R$ 4.026,50 |
| Eventos de comissão | 46 |
| Total de comissões | R$ 2.751,05 |
| Comissões liberadas e não pagas | R$ 1.202,90 |
| Demonstrações / comissões CRM | 13 / 1 |
| Documentos (metadados fictícios) | 16 |
| Propostas / itens de catálogo | 2 / 6 |
| Restrições de integridade não validadas | 0 |
| Buckets privados / objetos restaurados | 2 / 0 |

Estado segregado idêntico ao snapshot legado de referência (JSON e versão 84). Nenhum novo relacionamento inconsistente, ID duplicado ou perfil vinculado sem identidade Auth. Uma comissão CRM sem vínculo com contrato já existia na linha de base e foi mantida para revisão comercial; nenhuma correção ou exclusão automática.

O verificador de segurança retornou um aviso de proteção contra senhas vazadas desabilitada após o provisionamento de contas Auth. O recurso é disponibilizado no plano Pro ou superior, segundo a documentação do Supabase. Não foi alterado plano nem feito upgrade. Demais verificações sem alertas. Adoção de senhas exclusivas e revisão desse requisito no ambiente final permanecem necessárias.

## Pendências de aceite

1. Sessão de homologação no navegador: o portal de SuperAdmin abriu a tela de login; sem credenciais disponíveis ao agente, não foi possível acompanhar a navegação autenticada. O usuário deve iniciar a sessão; não compartilhar senha.
2. Teste funcional completo pelo portal: criar organização fictícia, emitir/renovar convite, ativar identidade de teste e testar perfis autorizados; validar desktop/mobile e arquivos fictícios. Recuperação de senha real exige endereço de teste sob controle do gestor e configuração de redirecionamento.
3. DataCrazy: conexão de teste com credencial inédita no armazenamento protegido e fluxo de teste do CRM, sem mudar produção.
4. Fase 0: recuperação integral de Auth e arquivos da produção não foi comprovada. Necessita procedimento autorizado de backup/restore antes de qualquer autorização de migração definitiva.

Etapas em testes; não confundir reconciliação técnica da homologação com aceite integral ou liberação para produção.

## Teste funcional do SuperAdmin — 20/11/2026

Com a sessão de SuperAdmin autenticada, o painel criou `HOMOLOGAÇÃO — Cliente fictício 01` (slug `homologacao-cliente-ficticio-01`), sem CNPJ ou dados reais. Foi emitido e renovado o convite para um administrador fictício exclusivamente nessa organização. O banco confirmou uma organização, um perfil administrativo não-SuperAdmin ainda não ativado, um convite pendente válido, um convite anterior revogado, estado financeiro novo vazio e três registros de auditoria (um cadastro e duas emissões). A fotografia financeira histórica da organização inicial permanece idêntica. Evidência visual local: `output/phase105-tenant-created.jpg` (antes da emissão do convite, sem tokens). O convite renovado permanece na interface para o usuário concluir a definição de senha. Não registrar tokens ou senhas nas evidências.

## Teste de interface e responsividade — 20/11/2026

- Sessão de Administrador da organização inicial abriu Visão geral e os dez demais módulos: Demonstrações, Empresas, Contratos, Recebíveis, Comissões, Produtos e regras, Metas, Automações, Propostas e Usuários e acessos. Não foram identificados erros visíveis de carregamento nas páginas. Perfis de plataforma aparecem como gerenciados separadamente. Teste visual sem gravação nos registros históricos.
- Os mesmos módulos foram abertos em viewport de celular de 390 × 844. A tela de Automações apresentava largura de documento de 466 px; layout corrigido com colunas adaptativas, controle de largura dos campos e abas de eventos com rolagem horizontal própria. Reteste: documento 375 px em viewport 390 px, 345 px em 360 px, 753 px em 768 px e 1265 px em 1280 px; sem excesso horizontal da página. Pacotes de homologação atualizados, sem publicação em produção.
- O novo administrador ainda não estava ativado na verificação do banco (zero tentativas, convite pendente, nenhuma identidade Auth). O portal estava na sessão da organização inicial. Identificado comportamento de navegação para URL de convite no mesmo documento: alteração do fragmento não inicializava a tela de ativação. Corrigido `hashchange` para recarregar o fluxo corretamente, preservando salvamentos pendentes, com teste local. A página de ativação foi aberta pelo convite válido e conferida visualmente; a senha deve ser definida pelo usuário. O estado do novo cliente continua vazio e a fotografia histórica permanece idêntica.
- 21 suítes locais aprovadas após as correções. Testes de gravação end-to-end de vendas, documentos e diferentes perfis ainda dependem da ativação da conta fictícia e login correspondente.
