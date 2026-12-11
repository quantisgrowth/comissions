# Pré-homologação local — Fases 2 e 3

Iniciar na raiz do repositório: `node scripts/prehomologation-server.cjs`.

Abrir `http://127.0.0.1:8001/`. A porta 8000 permanece reservada ao servidor de homologação anterior; o processo novo escuta apenas em 127.0.0.1.

Contas fictícias, todas com senha `Preview2026!`:

- `admin@preview.test` — administrador do grupo fictício.
- `vendedor@preview.test` — Closer da empresa fictícia principal.
- `sdr@preview.test` — SDR da mesma empresa.
- `outra@preview.test` — administrador de organização independente.

O navegador recebe exclusivamente configuração local e uma política de conteúdo que bloqueia conexões externas. São executados os controladores atuais de API, propostas e CRM, sobre adaptadores de banco, autenticação e documentos em memória. Não há acesso ao Supabase, credenciais reais, e-mail real, Asaas, DataCrazy externo ou persistência. Anexe somente documentos fictícios. Não é uma publicação e não substitui a homologação real, RLS, SQL e concorrência do PostgreSQL.

Roteiro: entrar como administrador, selecionar Quantis Lift EXEMPLO, abrir Produtos e regras, conferir plano/módulo e time; abrir Demonstrações e a ficha 360 de Locadora Exemplo, criar proposta vinculada; entrar como vendedor, registrar venda e enviar com anexo fictício; voltar como administrador e aprovar. Para validar isolamento, entrar como Outra organização. Reiniciar o processo restaura o cenário inicial, apagando apenas a memória da pré-homologação.

O teste `node checks/prehomologation-preview.cjs` abre uma instância independente e verifica HTTP, configuração local, catálogo, times, CRM simulado, proposta vinculada, venda, documento fictício, aprovação, recebíveis e visões dos usuários. Não altera a instância utilizada pelo usuário.
