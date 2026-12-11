# Fase 0 — homologação e ensaio de restauração operacional

## Objetivo e limites

O ambiente de homologação é um projeto Supabase separado. A produção continua
intacta. As migrações e os dados de teste não devem ser aplicados a produção.

O CSV da fase 0 é uma exportação de dados operacionais, não um dump completo
do PostgreSQL. O arquivo original deve ficar fora do Git, em local protegido.
O CSV não contém o banco de autenticação, hashes originais de convites nem os
payloads/respostas brutos de webhooks. Os bytes do Storage são guardados
separadamente nos ZIPs baixados do painel.

## Preparar uma nova homologação (projeto vazio)

1. Conferir o ID do projeto e confirmar que o schema `public` ainda está vazio.
2. Executar `node scripts/phase0-homologation-schema.cjs` para gerar a SQL
   de baseline. Revisar a saída e aplicar exclusivamente na homologação como
   migração versionada. O gerador usa os onze arquivos de schema existentes,
   mantém as definições e bloqueia acesso direto dos clientes às tabelas.
3. Comparar as colunas, tipos, nulabilidade, defaults e constraints do schema
   com o inventário de produção. Confirmar RLS ativo e buckets privados.
4. Gerar a carga de teste com `python3 scripts/phase0-sanitized-fixture.py
   /caminho/privado/backup.csv`. Revisar a saída antes de enviar para o banco.
   A carga deve executar apenas em uma baseline vazia; a transação verifica
   esse pré-requisito e falha caso já haja dados de perfis ou estado alterado.
5. Executar `backend/phase0-reconciliation.sql` e comparar com a fotografia
   original. Os totais financeiros, contagens operacionais e relacionamentos
   devem coincidir. O checksum do JSON não precisa coincidir porque os dados
   foram pseudonimizados.

## Proteção dos dados de teste

- Nomes, e-mails, contatos e identificadores são de teste ou pseudonimizados.
- Nenhuma conta Auth da produção é criada ou vinculada; os convites fictícios
  ficam revogados. Não utilizar a homologação para autenticar usuários reais.
- Dados bancários e CPF/CNPJ pessoais não são transportados; mensagens e
  conteúdos livres são substituídos por textos de teste.
- Documentos restaurados são apenas referências de teste arquivadas; os
  buckets não recebem imagens ou documentos reais. Não cadastrar manualmente
  entradas nas tabelas internas `storage.objects` para fingir objetos.
- Os valores monetários e as datas relevantes à comissão são mantidos para
  validar o motor financeiro. Não publicar esta fixture nem registrar sua
  saída no Git, em logs compartilhados ou em serviços externos.

## Critérios de aceite e pendências

Já é possível validar o schema e a recuperação de dados operacionais
anonimizados no PostgreSQL isolado. Isso não prova a recuperação integral de
Auth, dos arquivos do Storage, das configurações de integração ou dos segredos.
Para o ensaio integral: obter backup lógico oficial autorizado, restaurar
em ambiente separado e validar os objetos pelo Storage API, com acesso restrito.
Se não houver backup integral, aprovação expressa do gestor será necessária
antes de qualquer corte estrutural na produção. O desenvolvimento e os testes
isolados podem continuar sem modificar produção.
