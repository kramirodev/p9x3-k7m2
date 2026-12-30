---
title: Processos automáticos do ciclo do jogo (Q-159)
status: IMPLEMENTED
domain: ops
verified_against: e04bb15
verified_at: 2026-12-26
code_paths:
  - deploy/start.sh
  - backend/workers/automatic_cycle.py
  - backend/app/modules/automation/registry.py
  - backend/app/modules/automation/health.py
  - backend/app/api/v1/admin_automation.py
  - backend/app/core/config.py
adr_refs: []
supersedes: []
---

# Processos automáticos do ciclo do jogo

As rotinas centrais do backend agora rodam sozinhas no mesmo container do
Render, por um worker único (`workers.automatic_cycle`) iniciado pelo
`deploy/start.sh`. O intervalo padrão é **300 s (~5 min)**; não há promessa de
tempo real. A visão de saúde fica em um endpoint administrativo do backend.

## O que roda e em que ordem

`deploy/start.sh` sobe, em background, depois do uvicorn e do worker de
notificações:

```sh
python -m workers.automatic_cycle &
```

O worker executa, em sequência, as rotinas existentes (nenhuma regra de
negócio/pagamento/bloqueio foi alterada):

| # | Rotina (`cycle.<key>`) | Código reutilizado | O que faz |
|---|---|---|---|
| 1 | `advance_bookings` | `scripts/advance_bookings.py` | Expira temporizadores de reserva, fecha no-shows, expira substituições e estorna reservas canceladas. |
| 2 | `matchmaking` | `scripts/run_matchmaking.py` | Forma lobbies/partidas e expira entradas vencidas da fila. |
| 3 | `advance_matches` | `scripts/advance_matches.py` | Avança estados das partidas e abre/fecha rodadas de resultado. |
| 4 | `apply_ratings` | `scripts/apply_ratings.py` | Aplica MMR às partidas ranqueadas finalizadas. |
| 5 | `close_seasons` | `scripts/close_seasons.py` | Fecha temporada expirada (2026-Q4 legada -> T1 -> T2...), semeia a trilha, refaz snapshots e expira lotes de ingressos. Substitui o loop standalone que existia no `start.sh`. |
| 6 | `deliver_pass_months` | `scripts/deliver_pass_months.py` | Entrega ciclos mensais do passe e expira lotes/assinaturas vencidos. |
| 7 | `retry_webhooks` | `scripts/retry_webhooks.py` | Reprocessa webhooks pendentes do PSP pelo provedor configurado. |
| 8 | `release_payments` | `scripts/release_payments.py` | Cria obrigações faltantes e libera repasses vencidos. |
| 9 | `reactivate_suspensions` | `scripts/reactivate_suspensions.py` | Reativa contas com suspensão temporária vencida. |
| 10 | `analytics_outbox` | `app.modules.analytics.dispatcher.drain_analytics_outbox` | Drena a Outbox para o PostHog; sem chave configurada é no-op e não marca eventos. Usa o mesmo advisory lock do dreno inline. |

**Fora do ciclo (processos dedicados que continuam iguais):**

- **Avisos push:** `workers.notification_dispatch` continua no `start.sh`
  (intervalo base de 5 s, configurado por `JOGA_NOTIFICATION_DISPATCH_INTERVAL_SECONDS`).
  Desde a Q-200, quando o ciclo não processa nenhum evento, a espera cresce em
  dobra até `JOGA_NOTIFICATION_DISPATCH_IDLE_MAX_INTERVAL_SECONDS` (padrão 30 s)
  e volta ao intervalo base assim que houver atividade; o log de saúde
  `notification.worker` é gravado em todo ciclo ativo e, ocioso, só a cada
  `JOGA_NOTIFICATION_IDLE_LOG_INTERVAL_SECONDS` (padrão 300 s, abaixo do
  `stale_after_seconds` de 900 s). O ciclo **não** duplica o envio; o endpoint
  de saúde lê os eventos `notification.worker` desse worker como informação
  (`runner: dedicated`). A Q-158 segue responsável pelo registro de token e
  entrega ponta a ponta.
- **E-mail:** `InlineEmailDrain` na API (quando ligado) e os workflows
  `.github/workflows/email-worker.yml` / `email-cleanup.yml` continuam iguais.
  Desde a Q-200 o drain faz uma checagem leve de Outbox elegível antes de
  adquirir o advisory lock/sessão de envio e só calcula a latência diária
  quando houve envio no ciclo; o intervalo de 30 s foi mantido para não
  atrasar códigos de acesso.

**Por que essa ordem:** prazos de reserva liberam horários antes do
matchmaking; o matchmaking forma os lobbies; partidas/resultados avançam antes
de o MMR ser aplicado; o fechamento de temporada roda depois de resultados/MMR;
webhooks pendentes são reprocessados antes de calcular/liberar repasses; as
demais rotinas são independentes e o analytics drena por último os eventos
gerados no ciclo.

## Segurança da execução

- **Sem sobreposição:** o loop é sequencial e um advisory lock do PostgreSQL
  (`AUTOMATION_CYCLE_LOCK_KEY = 4426433103`) impede dois ciclos simultâneos
  (por exemplo, container + `--once` manual). Em SQLite de teste o lock é
  sempre concedido.
- **Timeout por rotina:** padrão de 45 s. Se uma rotina estoura, é marcada
  `timeout`, as demais continuam e o ciclo termina como `failed`. A thread
  antiga pode continuar viva até o I/O retornar; os próximos ciclos pulam
  aquela rotina (`status: skipped`, `reason: overlap`) até ela terminar.
- **Falha isolada:** exceção em uma rotina vira `failed` com o tipo/código do
  erro; não impede as outras nem derruba a API/Caddy (o worker é outro
  processo). Falha ao gravar o próprio `log_job` também é absorvida.
- **Idempotência:** o ciclo só chama os serviços existentes; locks, constraints
  e transições de estado já evitam duplicar partidas, reservas, repasses,
  avisos e temporadas. Rodar o mesmo ciclo duas vezes não cria duplicatas
  (há teste de integração cobrindo duas passadas no banco semeado).
- **Logs sem segredos:** a Q-200 passou a gravar **uma entrada final por rotina**
  (`finished`, `failed`, `timeout` ou `skipped`) e uma do `cycle.run` em
  `log_events` (`category=job`, `module=cycle.<key>`), em lote numa única
  sessão/commit; não há mais o evento `started` por rotina/ciclo (a saúde mostra
  o último resultado consolidado). Mensagem de exceção e stack não são gravadas
  pelo worker; o endpoint de saúde também não devolve mensagem, stack nem
  detalhes aninhados e aplica a redação já existente. Os scripts reutilizados
  mantêm seus logs relevantes (ex.: `season.close` só no fim e `ratings.apply`
  só quando houve partida/falha) e não recebem segredos novos.

## Como habilitar e configurar

- O worker já sobe automaticamente no `deploy/start.sh` (mesmo container,
  mesmo `JOGA_DATABASE_URL` com `joga_app`; a URL de migração já foi removida
  pelo `unset`). **Não precisa de migração, tabela nova, secret novo nem de
  mudança no dashboard do Render.** Basta o merge + deploy manual do Render.
- Variáveis lidas do ambiente (defaults já funcionam sem configurar nada):

  | Variável | Default | Faixa | Uso |
  |---|---|---|---|
  | `JOGA_AUTOMATION_CYCLE_INTERVAL_SECONDS` | `300` | 60–3600 | Intervalo entre ciclos. |
  | `JOGA_AUTOMATION_CYCLE_ROUTINE_TIMEOUT_SECONDS` | `45` | 5–600 | Timeout por rotina. |
  | `JOGA_AUTOMATION_CYCLE_STALE_AFTER_SECONDS` | `900` | 60–86400 | Idade em que a saúde marca `stale`. |
  | `JOGA_NOTIFICATION_DISPATCH_INTERVAL_SECONDS` | `5` | 1–300 | Intervalo base do worker de avisos (ativo). |
  | `JOGA_NOTIFICATION_DISPATCH_IDLE_MAX_INTERVAL_SECONDS` | `30` | 1–3600 | Teto da espera adaptativa quando ocioso. |
  | `JOGA_NOTIFICATION_IDLE_LOG_INTERVAL_SECONDS` | `300` | 1–3600 | Heartbeat do log de saúde quando ocioso. |
  | `JOGA_DATABASE_POOL_PRE_PING` | `false` | booleano | Q-200: sem `SELECT 1` por checkout; `pool_recycle` protege a conexão. |
  | `JOGA_DATABASE_POOL_RECYCLE_SECONDS` | `240` | 1–3600 | Recicla conexões antes da janela de ociosidade do banco externo. |

- Execução local/manual (usa o banco apontado por `JOGA_DATABASE_URL`; **nunca**
  rode contra o beta/produção para testar):

  ```powershell
  cd backend
  python -m workers.automatic_cycle --once      # um ciclo e encerra
  python -m workers.automatic_cycle             # loop no intervalo configurado
  python -m workers.automatic_cycle --interval 60
  ```

## Visão de saúde

`GET /api/v1/admin/automation/health` (somente `platform_admin`, mesma
autenticação Bearer/sessão dos outros `/api/v1/admin/*`; 401 sem sessão, 403
para não-admin). Não executa rotina nem cria tabela: lê o evento mais recente
de `log_events` para `cycle.run`, cada `cycle.<key>` e `notification.worker`.

Resposta resumida:

- `status`: `ok` quando o último `cycle.run` e todas as rotinas do ciclo estão
  `finished` e não `stale`; caso contrário `attention`.
- `interval_seconds`, `routine_timeout_seconds`, `stale_after_seconds`: config
  efetiva da API (mesmas variáveis).
- `cycle`: status/duração/última execução/detalhes do `cycle.run`.
- `routines[]`: `name`, `title`, `job`, `runner` (`cycle` ou `dedicated`),
  `status` (`finished`, `failed`, `timeout`, `skipped`, `running`, `never`),
  `last_event_at`, `last_run_at`, `duration_ms`, `error_code`, `stale`,
  `stale_after_seconds` e `details` (só escalares seguros; listas, objetos,
  `message`/`stack` e chaves sensíveis são filtrados).

O worker de avisos dedicado aparece como `runner: dedicated` e **não** derruba
o `status` geral; sem provedor configurado ele pode aparecer como `never`.
O endpoint é somente leitura e não grava auditoria. O painel web consome o
contrato em `/admin/automation` (tela "Processos automáticos", link no menu
administrativo), sob `AdminRoute`/`platform_admin`: mostra o estado geral, as
rotinas do ciclo com as que precisam de atenção primeiro e o worker dedicado em
bloco separado, sem exibir mensagem livre, stack ou detalhes brutos. A tela
atualiza a cada 30 s e mantém a última leitura quando uma atualização falha.

## Custo e limitações

- **Onde roda:** mesmo web service do Render Free (Caddy + uvicorn + worker de
  notificações + ciclo automático), sem serviço/cota adicional. No beta o
  container é mantido acordado pelo UptimeRobot (`/health/live` a cada 5 min)
  e pelo workflow keep-alive; se o Render dormir, o worker para junto e roda no
  próximo boot. Se o processo do worker morrer, não há supervisor: API/Caddy
  continuam, mas o ciclo só volta no próximo restart/deploy.
- **Neon/banco:** o ciclo consulta o banco a cada ~5 min (288 ciclos/dia), em
  várias sessões curtas; isso desperta o Neon com mais frequência que o antigo
  `close_seasons` de 10 min. Não há conexão mantida aberta entre ciclos.
- **Banda Service-Initiated (Q-200):** o Render cobra tráfego para banco
  externo (Neon) como Service-Initiated. Para caber nos 5 GB do Hobby sem
  mudar contratos nem a regra de 60 min: `JOGA_DATABASE_POOL_PRE_PING` passou a
  `false` com `pool_recycle` de 240 s; o worker de avisos espaça consultas
  ociosas até 30 s e grava heartbeat de 5 min; o ciclo grava logs finais em
  lote (uma sessão/commit) sem eventos `started`; o drain inline de e-mail
  checa Outbox elegível antes do lock/sessão de envio e só consulta latência
  quando enviou; analytics inline para sozinha sem provedor e espaça consultas
  ociosas até 300 s; `OutboxService.pending(event_type=...)` evita carregar
  eventos de outro tipo. A validação real de banda depende de deploy e
  medição no Render após o reset de 01/01/2027 (Q-202/#462).
- **Tempo:** revisão a cada ~5 min, sem tempo real. Um ciclo longo atrasa o
  próximo; o timeout de 45 s por rotina é o teto usual, mas threads de I/O
  travado não podem ser mortas à força (só puladas nos ciclos seguintes).
- **Avisos:** o ciclo não substitui o worker dedicado nem a Q-158; sem provedor
  de push configurado, avisos continuam sem entrega externa.
- **Saúde:** depende de `log_events` (retenção do `purge_observability` pode
  apagar eventos antigos); se o worker nunca rodou, aparece `never`/`stale`.
  Não há alerta externo nem histórico próprio; o endpoint não altera eventos.
- `docs/index.json` não é regenerado por esta entrega.

## Validação

```bash
sh -n deploy/start.sh
cd backend
python -m ruff check .
python -m ruff format --check .
python -m mypy app
python -m pytest tests/test_automatic_cycle.py tests/test_admin_automation_health.py -q
```
