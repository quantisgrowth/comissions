# Fase 3.01 — Entrada de demonstrações

## Alterações locais

- Cadastro manual e eventos DataCrazy compartilham validação de campos de lead, datas e valores monetários. O webhook aceita os nomes alternativos já suportados de identificação, empresa, contato e condições comerciais; agendamentos externos sem data continuam permitidos para preservar o comportamento existente.
- Valores inválidos são recusados antes de criar/editar registros comerciais; zero é preservado quando explicitamente informado, sem cair no valor alternativo do payload.
- Edições parciais preservam valores, responsáveis, status e observações não informados; o servidor devolve o lead vinculado mesmo sem alterações nos dados de contato.
- O campo de data/hora da edição usa o horário local, evitando deslocamento indevido quando o navegador converte o valor para ISO no envio.

## Evidências

`checks/demonstrations.cjs` cobre os dois canais, normalização de texto/e-mail, valores inválidos e zeros, ausência de mutação comercial em entradas inválidas e preservação dos campos em edição parcial, além dos fluxos existentes. Os 23 scripts de regressão passaram; verificação sintática e `git diff --check` sem erros.

## Limites da entrega

Não altera esquema nem dados remotos. Não publicada; a implantação coordenada da fase 2 ainda é pendência. A etapa 3.02 tratará estados e históricos com maior profundidade; a conversão financeira definitiva permanece na fase 5. Validar os eventos reais da integração com um payload autorizado antes do aceite final.

## Fase 3.02 — Estados e históricos (26/11)

- Oportunidades fechadas/perdidas não são reabertas por edição, reagendamento ou notificações antigas; a interface conserva acesso aos detalhes e ao histórico, mas não oferece ações incompatíveis.
- Conclusão repetida do CRM não substitui a data original. No-show/reagendamento tardios não desfazem comparecimento confirmado. Perda posterior à realização conserva comparecimento e data.
- Uma alteração de data exige a ação Reagendar, preservando a primeira data e adicionando histórico. Repetição do mesmo instante não cria registro adicional. Falha ao registrar histórico impede a atualização da data.
- Repetição sequencial de fechamento manual retorna a comissão anterior sem sobrescrever valores ou situação de pagamento.
- 23/23 scripts de regressão, incluindo casos acima; validação sintática e diff sem erros.
- Pendências antes de publicação: teste de concorrência e transação única no reagendamento manual (as duas operações de escrita existentes continuam separadas); a conversão financeira central/fechamento atômico permanece na fase 5. A publicação das alterações da API segue bloqueada; nenhuma mudança remota foi realizada.

## Fase 3.03 — Oportunidades, times e produtos (26/11)

- Cadastro manual e Ficha 360 permitem selecionar produto ou módulo ativo da empresa; o fechamento apresenta apenas catálogo da empresa da oportunidade.
- Servidor confere empresa, participantes ativos e autorizados, papel comercial e autorização de produto pelos times ativos. Sem time cadastrado, preserva a política padrão/legada. Alterações de responsáveis em oportunidade existente são reservadas a gestores e administradores.
- `product_id`, `sdr_id`, `closer_id` são vínculos já existentes. A Ficha 360 mostra os times atuais derivados desses vínculos; não grava um snapshot de equipe, nem altera vínculos históricos automaticamente. Seleção antiga sem alterações não é revalidada retroativamente.
- DataCrazy pode informar `comissions_product_id` (mapeamento explícito para o ID interno), validado no catálogo e nas regras dos responsáveis antes da criação. Eventos sem esse campo continuam aceitos; eventos posteriores não sobrescrevem a seleção existente. Validar a configuração de mapeamento real na etapa 3.05.
- Testes locais: plano e módulo, alteração válida, ausência de autorização de produto/papel, catálogo arquivado, preservação da seleção e integração mapeada. 23/23 scripts aprovados, sintaxe e diff sem erros.
- Nenhuma migração, publicação ou alteração de dados remotos. A seleção explícita/snapshot de um único time, caso passe a ser necessária, exigirá modelagem e migração posterior, sem transformar a associação atual em histórico fictício.

## Fase 3.04 — Vínculo de propostas e fechamento (26/11)

- Ficha 360 lista propostas vinculadas e permite criar uma proposta com cliente, contato, e-mail, telefone, contexto e item comercial da oportunidade. A condição inicial importa valor negociado positivo ou preço base, sem confirmar implantação automaticamente.
- O vínculo `demonstrationId` é opcional no JSON já versionado das propostas, validado no servidor na criação, preservado em edições e não pode ser trocado. Oportunidades encerradas não recebem novas propostas por esse fluxo; documentos existentes são preservados. Consulta respeita módulos, empresa, responsáveis e regras existentes de autoria.
- A Ficha mostra a referência de contrato já registrada quando existente. Aceitar proposta não dispara criação de cobrança, contrato ou comissão. A conversão definitiva e idempotente permanece na fase 5.
- O botão não é liberado se o endpoint necessário ainda estiver indisponível, evitando propostas sem vínculo por incompatibilidade entre versões.

## Fase 3.05 — Indicadores e validação local (26/11)

- Taxa de comparecimento considera reuniões já vencidas ou realizadas, excluindo futuras e sem data. Sem denominador, mostra Sem dados.
- Conversão = ganhos / (ganhos + perdas). Ciclo médio somente de reuniões realizadas. Pipeline inclui oportunidades realizadas ainda em negociação e separa MRR de implantação. Comissões excluem canceladas e respeitam o beneficiário; filtro continua pelo dia da reunião (Brasília), não pela data financeira.
- `checks/phase3-indicators.cjs` valida indicadores e preparação da proposta. `checks/proposals.cjs` valida criação, consulta, preservação do vínculo e rejeição de troca/encerramento. 24/24 scripts de regressão aprovaram.
- Pendente: validar o DataCrazy real em homologação com mapeamento autorizado e evento de teste, publicar as funções e a interface correspondentes e testar navegação web/mobile. Nenhuma alteração remota realizada; manter estados de revisão no ClickUp.
