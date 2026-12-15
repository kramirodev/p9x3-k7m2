# Texto de handoff ao organizador — JOGA

Assunto: Entrega da auditoria jurídica e documentos legais do JOGA

Organizador,

Concluí a auditoria documental e de implementação do JOGA e integrei os documentos jurídicos ao projeto em D:\joga\repo.

## Arquivos criados

- docs/legal/TERMOS_DE_USO.md
- docs/legal/POLITICA_DE_PRIVACIDADE.md
- docs/legal/AVISO_DE_PRIVACIDADE.md
- docs/legal/MATRIZ_TRATAMENTO_DADOS.md
- docs/legal/RELATORIO_AUDITORIA_JURIDICA.md
- docs/legal/HANDOFF_ORGANIZADOR.md
- mobile/src/legal/documents.ts

## Arquivos alterados

- mobile/src/screens/entrance.tsx
- mobile/src/screens/email.tsx
- mobile/src/screens/system.tsx

## Resumo do que foi feito

1. Os Termos de Uso, a Política de Privacidade e o Aviso de Privacidade foram redigidos com base no funcionamento real encontrado no código e na documentação, na versão 2026-12-15.
2. Os três documentos foram embarcados em mobile/src/legal/documents.ts e são exibidos no aplicativo:
   - na tela inicial e no fluxo de cadastro por e-mail e por telefone, com aceite dos Termos e ciência da Política/Aviso em caixas separadas e não pré-marcadas;
   - na tela "Antes de começar";
   - na tela "Termos e privacidade", com acesso separado a Termos, Política de Privacidade e Aviso de Privacidade.
3. A matriz de tratamento de dados e o relatório completo de auditoria estão em docs/legal/.
4. Não houve alteração de regras de negócio, matchmaking, rating, Trust Factor, pagamentos, reservas, geolocalização, permissões, coleta de dados, APIs, banco de dados, SDKs ou identidade visual. O backend e as migrações não foram modificados.
5. Verificação técnica: `tsc --noEmit` do mobile passou sem erros; Prettier foi aplicado nos arquivos móveis alterados.

## NÃO REVISAR NEM INCLUIR AGORA (fora do escopo desta entrega)

Os itens abaixo estão registrados apenas como achados/pendências no relatório de auditoria e **não devem ser revisados, alterados, implementados nem incluídos agora**:

- Direitos LGPD, exclusão/anonimização automática de conta, exportação de dados, limpeza manual/agendamento e retenção definitiva.
- Custódia, fiscal, NFS-e, operação em conta CPF, políticas de reembolso de passe/pacote, direito de arrependimento e divergências de cancelamento individual.
- Aceite não persistido no cadastro, publicação/aprovação da versão de Termos no backend e hashes de IP/user-agent do mecanismo existente.

Trate esses pontos como fora do escopo imediato: não revise agora, não os inclua nos documentos desta entrega e não proponha alterações sobre eles neste momento.

## Observações para continuidade

- A árvore de trabalho do repositório já estava com alterações pré-existentes do proprietário; preserve essas alterações e revise o `git status` antes de qualquer commit.
- Os documentos contêm campos expressamente marcados como "PENDENTE DE DEFINIÇÃO" (dados do operador, DPO e canal de atendimento); esses dados precisam ser confirmados pelo responsável antes de publicação.
- O relatório completo em docs/legal/RELATORIO_AUDITORIA_JURIDICA.md registra as divergências encontradas, as limitações da implementação e as pendências, com a seção "ESCOPO DE HANDOFF — NÃO REVISAR NEM INCLUIR AGORA".
- Próximos passos sugeridos: revisar apenas os documentos criados e as alterações de apresentação jurídica, confirmar os dados pendentes com o responsável e validar o typecheck do mobile.
