# Fase 4 — Evolução de propostas comerciais

## 4.01 — Propostas a partir da demonstração (26/11)

- Reutiliza o fluxo da Fase 3 de criação pela Ficha 360 com os dados da oportunidade e produto/valores iniciais, preservando o vínculo histórico.
- A listagem de propostas identifica documentos vinculados e oferece retorno à oportunidade quando está disponível no acesso atual. Uma oportunidade arquivada/indisponível não apaga nem modifica a proposta.

## 4.02 — Catálogo central e cálculos (26/11)

- Novas referências ao catálogo central exigem produto ativo, empresa, versão, categoria e natureza correspondentes. Referências históricas já salvas permanecem válidas após atualização ou arquivamento; itens legados continuam compatíveis.
- Valores comerciais em centavos; promoção somente para itens recorrentes, não superior ao preço normal. Parcelamento distribui o saldo em centavos na última parcela. Primeiro pagamento estimado considera a primeira parcela da implantação; projeção de período contabiliza implantação integral, serviços pontuais e recorrência com promoções temporárias.
- Rodaram 25/25 scripts de regressão, inclusive `checks/proposals.cjs` e a integração HTTP local `checks/prehomologation-preview.cjs` em novo processo independente. Sem publicação ou alteração de banco remoto.

## Pendências

Validação visual local; para carregar os controladores atualizados na instância em uso, reiniciar o servidor de pré-homologação quando os dados fictícios puderem ser descartados. Fase 4.03 definirá histórico de versões, envio e aceite; a conversão financeira definitiva continua na fase 5.

## 4.03 — Versionamento, envio e aceite (26/11)

- Estado inicial rascunho; envio, recusa, aceite, revisão e arquivamento passam por ação separada com validação no servidor e controle de versão. Envio/aceite bloqueados após a validade (dia de Brasília). Envio e aceite são registros internos, sem envio automático ou assinatura digital.
- Enviadas não são editadas diretamente; revisão retorna a rascunho e conserva o snapshot enviado. Aceita é somente leitura, guarda índice/nome e snapshot da opção, versão enviada, responsável, data, canal e evidência declarada. Nenhuma cobrança/contrato é gerada nessa ação.
- Histórico no JSON já versionado da proposta, em uma única atualização condicional; versões anteriores e eventos são imutáveis pelo editor. Limite de 40 snapshots/1 MB sem truncar dados existentes. Propostas legadas mantêm estado, sem inventar aceites ou versões anteriores; aceites legados sem opção não são elegíveis à conversão automática.
- UI: botão Envio / histórico, ações contextuais, indicação de vencimento, consulta de versões preservadas e PDF histórico. A versão atual do servidor local precisa ser reiniciada para carregar o novo backend; não reiniciar a instância do usuário automaticamente.
- Integração HTTP em processo isolado: envio, edição bloqueada, nova revisão, reenvio, aceite da segunda opção, condição inexistente rejeitada, aceite bloqueado para revisão e proposta vencida bloqueada. 25/25 scripts de regressão passaram. Sem alteração remota.

## 4.04 — Preparação do contrato (26/11)

- A ação Preparar contrato exige acesso a Contratos e proposta aceita com condição identificada. Guarda um registro de elaboração no JSON versionado da proposta, com ID estável, origem (proposta/versão enviada/opção/demonstração), cliente, representante, itens e respectivos snapshots, descontos, implantação/parcelas, fidelidade, pagamento e estimativas.
- Não cria registro operacional de contrato, recebíveis ou comissões. A distribuição de implantação por item, datas de cobrança, responsáveis e política de comissão ficam pendentes da conversão definitiva na fase 5. Itens legados/arquivados ou de natureza alterada são sinalizados para conferência, sem reescrever o aceite. O aviso retrata o catálogo no momento da preparação e deve ser revalidado na conversão.
- Ação idempotente: repetição devolve a mesma preparação; gravação com CAS, histórico e autoria. Interface apresenta condições preservadas e pendências, inclusive opção aceita de fidelidade/implantação isenta do exemplo.
- Testes HTTP: preparação da segunda opção, trajetória R$ 371,50 / R$ 471,50 / R$ 546,00, 12 meses R$ 5.058,00, preservação do aceite, repetição sem duplicar e rejeição de rascunho. Nenhum contrato ou recebível criado. 25/25 scripts aprovados, sem alterações remotas.

## Ajuste do percurso comercial — comparecimento antes da proposta (26/11)

- A lista e a Ficha 360 oferecem Compareceu/No-show; após comparecimento, Propostas, follow-up e trial. A ação de ganho direto foi removida do caminho visual; a API manual não cria mais novo fechamento paralelo. Fechamentos históricos permanecem consultáveis. Propostas vinculadas exigem comparecimento confirmado na criação/envio/aceite, e a demonstração já realizada não volta a no-show por ação comum. Propostas avulsas continuam permitidas.
- Fechamento na primeira reunião: criar proposta após confirmar a reunião, registrar apresentação pelo canal Reunião, registrar aceite da opção e preparar contrato. A confirmação operacional definitiva depende da fase 5. O comportamento legado de `deal_won` recebido do CRM ainda requer reconciliação na conversão central; não foi alterado nesta correção de interface/fluxo manual.
- Preparar e-mail abre rascunho editável (destinatário, assunto, mensagem, condições e validade) e permite copiar. Anexar PDF manualmente; somente o operador registra envio após realmente enviá-lo. Pré-homologação não envia e-mail real. O envio transacional automático requer serviço externo por função de backend; SMTP padrão do Auth não é transporte geral de propostas.
- Testes locais: proposta vinculada antes do comparecimento rejeitada, no-show e confirmação, criação após comparecimento, rascunho de e-mail com valores e validade. 25/25 scripts aprovados. Não houve publicação nem envio real.
