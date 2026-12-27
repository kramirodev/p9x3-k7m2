# Instruções permanentes do repositório — JOGA

## 1. Fonte da verdade

Antes de qualquer tarefa, leia:
1. `AGENTS.md` aplicável ao diretório.
2. `docs/atual/README.md` e os documentos de `docs/atual/` ligados ao assunto — documentação oficial do estado presente.
3. A issue atual e as decisões vigentes do dono.
4. `GOALS.md` e `PLANS.md` para objetivos, limites e ordem das fases.
5. `docs/JOGA_DOCUMENTACAO_CONCEITO_PRODUTO.md` e `docs/JOGA_DOCUMENTACAO_TECNICA.md` como referência histórica/arquitetural; podem estar defasados em relação ao código.
6. `harness/build-log.md` e o arquivo da fase atual, se existirem.

**Fonte de verdade do produto:** o comportamento implementado e verificável no repositório, as decisões atuais do dono/issues e `docs/atual/`. A documentação antiga em `docs/` é histórica: em caso de conflito, prevalecem o código implementado, a issue/decisão atual e `docs/atual/`, sem apagar o histórico; registre divergências antigas em `docs/atual/CONTRADICOES_E_PENDENCIAS_DOCS_ANTIGOS.md`.

**Toda issue sobre base do produto** (regras, estado das áreas, jornadas, arquitetura ou decisões) deve atualizar `docs/atual/` no mesmo trabalho/PR, sem esperar uma tarefa de documentação separada.

Em caso de contradição, não escolha silenciosamente. Informe o conflito, indique os arquivos e proponha uma decisão. Decisões aprovadas que alterem arquitetura, segurança, dados ou contratos devem ser registradas em `docs/ADR/`. Em matéria de ordem, escopo e critérios de saída de execução, prevalece `PLANS.md`. O arquivo técnico antigo `docs/DOCUMENTACAO_TECNICA.md` foi substituído por `docs/JOGA_DOCUMENTACAO_TECNICA.md` e não deve ser consultado.

### Graphify antes de explorar código

Antes de explorar código, use o grafo central do JOGA em `D:\joga\coord\wt-graphify\graphify-out` (`GRAPH_REPORT.md`, `graph.json` ou `graph.html`) com consultas pontuais (`query`, `def`, `callers`, `callees`, `outline`, `explain`, `path`) e só depois abra os arquivos indicados. Nunca leia o `graph.json` inteiro no contexto. O grafo é índice de símbolos e caminhos, não prova de regra de negócio; confirme no código/testes.

- CLI neste ambiente: `D:\joga\repo\.tools\graphify-venv\Scripts\python.exe -m graphify <comando> ... --graph D:\joga\coord\wt-graphify\graphify-out\graph.json`
- Ao terminar uma issue com mudanças de código, atualize o grafo do worktree: `D:\joga\repo\.tools\graphify-venv\Scripts\python.exe -m graphify update <caminho-do-worktree>`
- Não commite `graphify-out/` (artefato regenerável, ignorado). A coordenação atualiza o grafo central após o merge.

## 2. Papel e forma de trabalhar

Atue como engenheiro de software sênior, priorizando correção, segurança, simplicidade operacional e manutenção. Inspecione o repositório antes de editar. Não presuma que uma tarefa autoriza reescrever módulos não relacionados.

Para cada tarefa:
- Resuma o objetivo, arquivos prováveis, riscos e escopo.
- Faça primeiro uma inspeção somente de leitura.
- Identifique testes existentes e comandos reais do projeto; não invente comandos.
- Proponha uma alteração pequena e verificável.
- Implemente somente o escopo aprovado no pedido atual.
- Execute os testes e verificações relevantes.
- Revise o diff e procure regressões, exposição de dados e mudanças não solicitadas.
- Relate arquivos alterados, comandos executados, resultados observados e limitações.
- Pare ao terminar a fase/tarefa. Não inicie a próxima automaticamente.

Use ciclo Red → Green → Refactor → Verify quando aplicável. Não declare testes aprovados se não foram executados.

### Regras de UX do dono

Valem para qualquer tela ou fluxo do app mobile e do painel web:
- **Hierarquizar a informação:** uma fonte principal por dado, com hierarquia visual clara; não competir com avisos e rótulos redundantes.
- **Sem repetição nem avisos inúteis:** não repetir a mesma informação/estado em card, badge, aviso e rodapé; não exibir avisos de recursos bloqueados no beta sem necessidade.
- **Nada de tela/aba “teleportando”:** usar transições/motion coerentes na navegação (push/pop, fade/slide) em vez de troca seca; preservar estado e evitar saltos de layout.
- **Sem card dentro de card.**
- **Gutter 20:** usar o gutter único de 20 dp no app mobile como margem lateral padrão do conteúdo, sem aninhar margens.

## 3. Arquitetura obrigatória

- Produto dos jogadores exclusivamente mobile: Android e iOS.
- Cliente mobile em React Native + TypeScript, sujeito a prova técnica de módulos nativos antes de fixar bibliotecas.
- Backend Python + FastAPI em monólito modular.
- PostgreSQL + PostGIS é a fonte oficial da verdade.
- Redis é auxiliar quando/onde usado: cache, rate limiting, presença e distribuição efêmera de eventos. Nunca é autoridade para partidas, resultados ou rating. Não consta nas dependências travadas atuais do backend (ver `docs/atual/ARQUITETURA_SIMPLES.md`); não descrever Redis como serviço ativo sem evidência/confirmação.
- Workers são processos separados, mas não microserviços independentes no MVP.
- O aplicativo conversa com o backend por contratos HTTP/WebSocket versionados. Nunca acessa o banco diretamente.
- **Estado exibido vem do servidor.** Catálogo, preço, elegibilidade de passe/chave, estado de fila/lobby, entitlement e cálculo são produzidos pelo backend; o app envia **intenção** e nunca o estado resultante. O endpoint que devolve estado é a única leitura do app — o cliente não reconstrói nem corrige estado localmente.
- **Não criar site público/vitrine para jogadores** (landing page, SPA pública, loja ou site de estabelecimentos). O painel web é autenticado e ferramenta de gestão; não é site público.
- São permitidas exceções técnicas restritas, sem interface pública:
  - rotas ocultas de download direto do APK `/baixar` (arm64) e `/baixar/32` (armv7), fora de `/api/v1`, sem autenticação e sem link no painel — sem URL configurada respondem `204` sem corpo; com URL HTTPS configurada respondem `302` direto ao APK, sem página intermediária;
  - domínio técnico para associações de passkeys e arquivos `.well-known` (ex.: `assetlinks.json`).
  Essas exceções não autorizam criar interface web pública.
- Não adicionar Kafka, Kubernetes ou microserviços sem evidência de necessidade e uma ADR aprovada.

## 4. Segurança e privacidade: invariantes

- Toda autorização é verificada no servidor, em cada recurso e operação. UUID não substitui autorização.
- Telefone verificado é identificador de contato, não prova de identidade civil nem prova de pessoa única.
- A identidade interna usa UUID; telefone nunca é chave primária.
- OTP é temporário, de uso único, limitado, armazenado de forma protegida e nunca registrado em logs.
- Passkeys são o método preferencial; SMS não é o único mecanismo de recuperação de conta.
- Segredos nunca entram no Git, em logs, no bundle mobile ou em arquivos `.env` versionados. Só `.env.example` com placeholders.
- Tokens de renovação devem ser rotativos, revogáveis e armazenados no servidor somente como hash.
- Dados pessoais e localização devem ser minimizados. Não implementar rastreamento contínuo em segundo plano no MVP.
- Toda entrada externa é validada no backend. Usar queries parametrizadas, limites de tamanho, paginação e rate limiting.
- Não confiar em MMR, Trust Factor, papel, estado de conta, resultado ou permissões enviados pelo cliente.
- **Cliente nunca é fonte verificada.** Catálogo, preço, elegibilidade de passe/chave, entitlement, estado de fila/lobby, partida e resultado enviados pelo app são intenção, não prova; o servidor revalida e devolve o estado canônico.
- Ações administrativas e alterações competitivas precisam de autorização, justificativa e auditoria.
- Uploads/evidências devem ter tipo, tamanho, autorização e retenção controlados; armazenamento privado.

## 5. Integridade competitiva

- O backend é o único responsável por formar partidas, validar transições, aceitar resultados e calcular rating.
- Partidas e resultados são transacionais e idempotentes.
- Uma partida em disputa não altera MMR.
- MMR é separado por modalidade/formato e nunca é editável pelo cliente ou diretamente pelo painel.
- Histórico de rating e auditoria são append-only; correções são eventos compensatórios, não exclusões silenciosas.
- Trust Factor é separado de MMR. Denúncia isolada não gera punição automática.
- Redis, push, WebSocket e GPS não são prova de estado competitivo ou presença por si sós.
- Proteger filas e formação de partidas contra concorrência, duplicidade e condições de corrida usando transações e constraints do PostgreSQL.

## 6. Organização e limites de código

- Separar `mobile/`, `backend/`, `infra/`, `docs/` e `harness/`.
- Organizar por domínio; evitar arquivos gigantes, dependências circulares e camadas genéricas sem necessidade.
- Rotas HTTP devem ser finas; regras de negócio pertencem a casos de uso/serviços do domínio.
- Schemas de entrada/saída explícitos; não retornar entidades ORM diretamente.
- Toda alteração de banco passa por migração Alembic revisável. Não editar schema de produção manualmente.
- Não introduzir abstrações, dependências ou padrões antes de uma necessidade concreta.
- Fixar versões e manter lockfiles. Atualizações de dependência devem ser justificadas e testadas.
- Não fazer refatoração ampla junto com uma feature, salvo necessidade demonstrada.

## 7. Testes e qualidade

- Testar regras de domínio sem depender de rede ou serviços reais.
- Testes de integração usam banco de teste isolado e exercitam constraints/migrações.
- Testar autorização negativa (usuário A não acessa recursos do usuário B).
- Testar idempotência, concorrência, repetição de eventos e falhas de dependências.
- Para autenticação, testar expiração, replay, limite de tentativas, rotação, revogação e recuperação.
- Para partidas/rating, testar estados inválidos, submissões simultâneas, disputas e aplicação única do rating.
- Não desabilitar testes, type checks, lint ou verificações de segurança para fazer CI passar.
- Não reduzir cobertura de uma regra crítica sem justificar e propor compensação.

## 8. Git e ações externas

- `main` deve permanecer sempre em estado verificável.
- Use branches curtas `feat/<fase>-<assunto>`, `fix/<assunto>` ou `docs/<assunto>`.
- **Workers não fazem commit, push, deploy, PR nem alteração no GitHub.** Trabalham somente na worktree/branch designados, deixam as mudanças lá e relatam o que fizeram; integração, merge, PR e deploy ficam com a coordenação/dono.
- A coordenação/dono não faz commit, push, merge, release, deploy, migração em ambiente compartilhado nem alteração de serviço externo sem autorização explícita para aquela ação. Não force push, não reescreva histórico e não use comandos destrutivos como `git reset --hard` ou `git checkout --` sem pedido explícito.
- Nunca use credenciais reais em ambiente de teste. Solicite autorização antes de acessar sistemas externos ou gerar custos (SMS, mapas, hospedagem etc.).
- **Automações:** as automações de coordenação/triagem e lanes agora rodam nesta conversa (sessão persistente do coordenador/OpenCode), sem Windows Task Scheduler. Não crie, altere nem dependa de tarefas no Task Scheduler para elas. O ciclo automático do produto (`workers.automatic_cycle`, iniciado por `deploy/start.sh`) é outro mecanismo e segue `docs/ops/PROCESSOS_AUTOMATICOS.md`.
- **Contexto das sessões (regra do dono, 27/12/2026):** sessões e lanes que passarem de **600 mil tokens de contexto** devem usar `/compact` (ou ser resumidas e renovadas a partir do resumo) antes de continuar; não empilhar mais contexto acima desse limite, inclusive na conversa do coordenador. O resumo deve preservar o estado das lanes, issues/PRs abertos, decisões do dono, regras e próximos passos. (A regra do graphify antes de explorar código já está na seção 1 e em `docs/atual/README.md`.)

## 9. Relatório obrigatório ao concluir

Apresente:
1. O que foi feito e o que ficou fora do escopo.
2. Arquivos criados/alterados.
3. Testes e comandos realmente executados, com resultado.
4. Riscos, limitações e decisões pendentes.
5. Como reproduzir a validação.
6. Confirmação de que não iniciou a próxima fase e não executou ações externas não autorizadas.
7. O que o agente do app mobile precisa implementar ou ajustar para consumir a entrega.
8. O que o agente do site/painel precisa implementar ou ajustar para consumir a entrega.
9. Qual é a próxima fase do `PLANS.md`, com dependência e decisões pendentes.
10. Confirmação das obrigações vivas: grafo do worktree atualizado se houve mudança de código (sem commitar `graphify-out/`) e `docs/atual/` atualizado se a issue toca base do produto.
