# Documentação atual do JOGA

**Atualizada em:** 27/12/2026
**Versão mobile registrada no código:** 1.0.6 (APK 1.0.6 em geração; 1.0.5 era a versão anterior)
**Ícones:** 7 assets PNG otimizados integrados em `mobile/assets` (~624 KB; Q-166/#387, código mergeado; validação visual em aparelho pendente). Os arquivos não usados de Instagram/semfundo não foram copiados.
**Google Auth:** backend, botão Android, redirect nativo do build próprio e login/cadastro no painel web implementados no código (#390 / Q-170, #414 / Q-178, #442 / Q-192; ADR 0096); no app, as flags `EXPO_PUBLIC_GOOGLE_*` são lidas estaticamente para o inline do Expo no release (#449 / Q-195; bundle Android de release validado por export sem Gradle contém os client IDs e não mantém o nome `EXPO_PUBLIC_GOOGLE`); credenciais OAuth do Google Cloud/Render configuradas em 27/12 (client IDs públicos fora do repositório) e `assetlinks.json` do painel atualizado com o SHA-256 da chave de assinatura própria; validação em build próprio Android e em navegador real, Play Store e Apple/iOS pendentes. O botão no app fica oculto no Expo Go e sem flag/client IDs; no painel fica oculto sem `JOGA_GOOGLE_WEB_CLIENT_ID` (client ID Web público, sem Client Secret). Os documentos em `docs/legal/` foram atualizados (versão 2026-12-26) com os dados do responsável (sem CNPJ; DPO ainda pendente de definição).

**Google Auth no app — login só entra em conta existente (Q-197/#453, backend nesta branch; mobile na Q-198):** `POST /api/v1/auth/google` não cria mais conta: e-mail verificado sem conta JOGA com cadastro aberto responde `409 google_signup_required` sem criar usuário (cadastro fechado/desabilitado/restrito mantêm os códigos atuais). A criação virou `POST /api/v1/auth/google/register`, com `display_name` obrigatório informado pelo app (mesma política do cadastro por e-mail), `referral_code` opcional, conta verificada sem senha, mesmos eventos/boas-vindas/auditoria e login idempotente se a conta já existir; o painel web (`/auth/web/google`) não mudou.

Esta é a documentação atual do JOGA. A fonte de verdade para o estado do produto é o app implementado e o comportamento real quando verificável, junto com as issues e decisões atuais do dono. A documentação antiga em `docs/` é histórica e está sendo corrigida; em caso de conflito, use esta série para entender o que está utilizável hoje, sem apagar o registro antigo.

**Toda issue sobre base do produto** (regras, estado das áreas, jornadas, arquitetura ou decisões) deve atualizar `docs/atual/` no mesmo trabalho/PR.

Não tivemos acesso ao ambiente do beta durante esta revisão. Onde a configuração ou execução fora do repositório não pôde ser confirmada, está marcado **DESCONHECIDO**. O dono confirmou que o Passe de Elite funciona no beta e que os demais pagamentos ficam bloqueados de propósito.

**Regra de quadra pública:** pública é grátis por definição; o horário de funcionamento determina quando pode ser usada. Explorar serve para descobrir/localizar quadras e consultar horários, não para reservar uma quadra pública. O cadastro/publicação com preço zero e a exibição dos horários na vitrine/detalhe foram implementados no código (Q-160; validação Expo Go pendente). A exibição unificada como "Horário de funcionamento" (horário efetivo: expediente comercial quando existir, senão a agenda semanal da quadra), sem "Agenda semanal" duplicada por espaço, e a regra de que o expediente comercial substitui a agenda da quadra para disponibilidade no matchmaking, exibição e `next_slots` (preço/faixa de quadra particular continuam vindo da agenda/preço do espaço quando existir) foram implementadas no código (Q-169/#391 e Q-177/#412; validação Expo Go pendente; ADR 0097). O backend e o mobile de Explorar (Q-181/#417 e Q-182/#421, código implementado; validação Expo Go pendente) usam busca `q` por nome/cidade/endereço no servidor, `open_now`/`closes_at`/`next_open_at` no fuso da quadra e disponibilidade por espaço/dia em `GET /discovery/bookable-venues/{id}/availability?from&to` (janelas, horários, preço/faixa e `available`); a tela mantém busca, filtros e rolagem na troca de segmento, mostra status real e calendário por dia, e não exibe CTA/botões de reserva para pública nem “Reservar” para particular no beta; `neighborhood` fica nulo no contrato porque o modelo não guarda bairro separado (a busca cobre nome/cidade/endereço).

**Painel web — login/cadastro com Google (Q-192/#442, código nesta branch):** a tela de login do painel mostra “Entrar com Google” / “Criar conta com Google” quando `JOGA_GOOGLE_AUTH_ENABLED=true`, `JOGA_GOOGLE_CLIENT_IDS` inclui o client ID Web e `JOGA_GOOGLE_WEB_CLIENT_ID` está definido; `GET /api/v1/auth/web/google/config` informa a configuração pública (sem segredo) e `POST /api/v1/auth/web/google` valida o ID token no servidor com a mesma regra de conta da ADR 0096 (e-mail verificado vincula à conta existente; cadastro aberto cria conta verificada; conta restrita/cadastro fechado são bloqueados), emite a mesma sessão do painel (refresh em cookie HttpOnly + CSRF), com auditoria e limite por IP. O navegador usa redirecionamento OIDC `response_type=id_token` com `state` e `nonce`, sem Client Secret e sem script de terceiros; a CSP e o COOP atuais permanecem. Sem configuração, o botão não aparece e o endpoint responde `google_auth_disabled`. Validação em navegador real e configuração dos redirect URIs `/login` no Google Cloud e das variáveis no Render ficam fora do repositório. O painel continua autenticado, sem site público nem link de APK.

**Painel web — Hoje, expediente e saúde do ciclo (Q-190/#426, código nesta branch):** a visão geral da organização mostra o bloco “Hoje” por estabelecimento (status aberto/fechado/sem expediente e próxima reserva de hoje) e o status de hoje na lista de estabelecimentos, com as solicitações para responder só no KPI; a página do estabelecimento mostra o horário de funcionamento efetivo no cabeçalho e o atalho “Editar expediente”; `/admin/automation` lidera com o estado do ciclo. O resumo vem do servidor pela mesma regra de horário efetivo do app (ADR 0097), sem nova migração ou regra de reserva/pagamento. O painel segue autenticado, sem site público nem link de APK.

**Duração única de 60 minutos (Q-193/#444, código nesta branch):** toda sessão do JOGA tem 60 minutos fixos. No app, “Criar lobby” não oferece mais chips 60/90/120 nem campo “Outro”: exibe “Duração: 60 min” estático e envia `duration_minutes: 60`; o backend recusa lobby fechado com duração diferente de 60 (`422 invalid_duration`, omitido usa 60). Formatos esportivos (`sport_formats.duration_minutes`, `play_minutes + break_minutes = 60`) e vagas de quadra (`venue_availability.slot_minutes = 60`) são fixos em 60 no backend, na API admin, no painel web (campos somente leitura) e no banco via migração Alembic `a444b5c6d7e8`, que normaliza dados existentes e encurta lobbies abertos com mais de 60 min. Janelas de disponibilidade do jogador, prazos operacionais (check-in, T1–T4, votação de 10 min, timeouts) e prazos administrativos não mudam. Validação em aparelho/Expo Go e no beta pendente.

## Regras permanentes de trabalho

As mesmas regras estão registradas em `AGENTS.md` e valem para todo agente/worker:

- **Graphify antes de explorar código:** usar o grafo central em `D:\joga\coord\wt-graphify\graphify-out` (`GRAPH_REPORT.md`/`graph.json`/`graph.html`) com consultas pontuais (`query`, `def`, `callers`, `outline`, `explain`) antes de abrir código; nunca ler `graph.json` inteiro no contexto. Ao terminar mudança de código, atualizar o grafo do worktree (`D:\joga\repo\.tools\graphify-venv\Scripts\python.exe -m graphify update <worktree>`), sem commitar `graphify-out/`; a coordenação atualiza o grafo central após o merge.
- **Documentação viva:** toda issue sobre base do produto (regras, estado das áreas, jornadas, arquitetura ou decisões) atualiza `docs/atual/` no mesmo trabalho/PR.
- **UX do dono:** hierarquizar a informação; sem repetição nem avisos inúteis; nada de tela/aba “teleportando” (transições/motion); sem card dentro de card; gutter 20.
- **Workers:** não fazem commit, push, deploy, PR nem alteram o GitHub; deixam as mudanças na worktree designada e relatam.
- **Automações:** as automações de coordenação/triagem e lanes agora rodam nesta conversa (sessão do coordenador/OpenCode), sem Windows Task Scheduler. O ciclo automático do backend (`workers.automatic_cycle`) é outro mecanismo (ver `docs/ops/PROCESSOS_AUTOMATICOS.md`).
- **Contexto (600 mil tokens):** sessões e lanes acima de 600 mil tokens de contexto devem usar `/compact` (ou ser resumidas e renovadas a partir do resumo) antes de continuar, preservando lanes, issues/PRs abertos, decisões do dono, regras e próximos passos. O mesmo vale para a conversa do coordenador.
- **Site público e `/baixar`:** não há site público/vitrine para jogadores; o painel web é autenticado. As rotas ocultas `/baixar` (arm64) e `/baixar/32` (armv7) são exceção técnica de download direto do APK, sem autenticação e sem link no painel: respondem `204` sem configuração e `302` para o APK HTTPS quando configuradas, sem página intermediária. Isso não autoriza interface web pública.

## Leia por assunto

1. [Estado atual do app](ESTADO_ATUAL_DO_APP.md) — visão das áreas e seus limites.
2. [Jornadas do usuário](JORNADAS_DO_USUARIO.md) — o que a pessoa percorre e onde para.
3. [Regras e decisões](REGRAS_E_DECISOES.md) — regras efetivas, incluindo pagamentos, quadras, passe e pendências por issue.
4. [Arquitetura simples](ARQUITETURA_SIMPLES.md) — app, painel, API, dados, integrações, rotas de download e rotinas.
5. [Contradições e pendências antigas](CONTRADICOES_E_PENDENCIAS_DOCS_ANTIGOS.md) — documentos a corrigir depois, sem reescrevê-los nesta tarefa.

## Como ler os status

- **Funcionando:** há caminho utilizável no app/código; não significa que todos os ambientes externos foram testados.
- **Código mergeado; validação pendente:** implementado na `main` com testes no repositório quando aplicável, mas ainda não validado em aparelho/Expo Go ou no beta.
- **Código implementado; credenciais/validação pendentes:** a implementação existe no código da branch/PR, mas depende de configuração externa e ainda não foi validada em aparelho/beta.
- **Decisão confirmada; implementação pendente:** regra decidida pelo dono, ainda sem implementação (issue indicada no texto).
- **Bloqueado de propósito:** o app impede o uso nesta fase beta; não é autorização para liberar.
- **Em breve:** não há jornada utilizável completa no app, ou a tela/etapa está oculta.
- **Em revisão:** há divergência entre tela e implementação, ou a operação depende de ambiente/rotina não verificado.

Esta série descreve o estado, não aprova mudanças de produto, configuração, banco de dados ou operação.
