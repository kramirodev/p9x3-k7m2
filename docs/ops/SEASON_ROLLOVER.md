---
title: Virada automática de temporada no container (Render)
status: IMPLEMENTED
domain: ops
verified_against: e04bb15
verified_at: 2026-12-26
code_paths:
  - deploy/start.sh
  - backend/scripts/close_seasons.py
  - backend/workers/automatic_cycle.py
  - backend/app/modules/season/service.py
adr_refs: [ADR-0043, ADR-0092, ADR-0093]
supersedes: []
---

# Virada automática de temporada no container

O beta está na temporada **2026-Q4** (legada). Pela decisão do dono (Q-141), a
próxima temporada começa em **2026-12-24** e se chama **T1 (Temporada 1)**, com
a trilha nova de **11 níveis, 2.400 XP e cards**; depois vêm **T2, T3...**
sequenciais. O fechamento e a abertura da próxima temporada sobem junto com o
container, via `deploy/start.sh`.

## Por que 2026-Q4 é legada

- **2026-Q4** é a temporada legada atual: não recebe linha em `season_rules` e
  continua com a trilha de 30 níveis, 150 XP por nível e teto diário de 1.000
  XP. Ela não é migrada nem reescrita.
- A partir da **Q-141**, temporadas novas são **T1, T2, T3...** (T1 = Temporada
  1, com início em **2026-12-24**); `seed_current_season` e
  `close_expired_season` passam a criar/abrir essa sequência, e
  `SEASON_RULES_V2_FROM` pode ser ajustado pela Q-141. A Q-141 no backend
  implementa a sequência e a virada forçada (`scripts/start_season.py`).
- Nas temporadas novas (T1 em diante), `ensure_season_rules` cria
  `season_rules` (teto de 500 XP/dia, total de 2.400 XP, 11 níveis) e
  `seed_season_track` semeia a trilha nova (limiares de 218 a 2.400 XP, cards
  reais e insígnia de fundador).

## Virada automática no `start.sh`

- `deploy/start.sh` roda em `/app/backend`, roda `alembic upgrade head` com o
  papel de migração e faz `unset MIGRATION_DATABASE_URL JOGA_MIGRATION_DATABASE_URL`
  antes de subir API e workers. Desde a **Q-159**, o fechamento de temporada é
  uma das rotinas do ciclo automático, iniciado em background após o uvicorn e o
  worker de notificações, antes do `exec caddy`:

  ```sh
  python -m workers.automatic_cycle &
  ```

- O worker chama `scripts.close_seasons.run_once` a cada ciclo (padrão **300 s**
  por `JOGA_AUTOMATION_CYCLE_INTERVAL_SECONDS`), no lugar do antigo loop
  standalone `close_seasons --loop --interval 600`, que foi removido do
  `start.sh` para não duplicar a rotina. Detalhes do ciclo, ordem, timeout e
  saúde em [`PROCESSOS_AUTOMATICOS.md`](PROCESSOS_AUTOMATICOS.md).
- `backend/scripts/close_seasons.py` continua aceitando `--loop` e `--interval`
  para uso local. Ele usa `JOGA_DATABASE_URL` (papel `joga_app`, somente DML),
  não precisa de URL de migração/owner nem de nova migração, e não requer
  secrets novos.
- Roda em background no mesmo web service do Render (Caddy + uvicorn + worker
  de notificações + ciclo automático), sem serviço extra e sem consumir outra
  cota do Render. Se o processo falhar ou morrer, o container continua servindo
  API e painel; o ciclo captura exceções por rotina, registra `log_job` e repete
  no intervalo.
- A cada ciclo `run_once` chama `close_expired_season`, refaz snapshots de
  temporadas fechadas e expira lotes de ingressos vencidos (`expire_due`).
  Enquanto a temporada vigente não expirou, o passo é no-op para temporadas
  (não fecha nem cria nada), mas ainda registra o job e expira lotes vencidos.
- Na virada, `close_expired_season` fecha a temporada expirada (a **2026-Q4**
  legada, na primeira vez), chama `seed_current_season` + `seed_season_track` e
  abre a **T1 (Temporada 1)** com a trilha nova; as viradas seguintes abrem
  **T2, T3...**. Com a decisão do dono, a T1 começa em **2026-12-24**. O
  intervalo de 300 s limita o gap sem temporada ativa a ~5 min (mais o tempo de
  uma execução); até a rotina rodar, `/progress/track` pode responder
  `season_not_found`. O ciclo ainda toca o banco (`log_job` grava `log_events`)
  a cada ~5 min, então o Neon é despertado nesse intervalo.

## Container acordado no beta

- No beta, o monitor **UptimeRobot** (`GET /api/v1/health/live` a cada 5 min,
  `docs/DEPLOY_DEMO.md` §10) mantém o container do Render Free acordado, junto
  com o workflow keep-alive (`.github/workflows/keepalive.yml`, Q-139). Sem
  tráfego, o Render Free dorme após 15 min e o worker para junto com o
  container; ao acordar, o próximo boot reinicia o worker e o ciclo roda
  imediatamente.
- O ping de `/health/live` não consulta o banco; quem consulta é o ciclo
  automático a cada ~300 s.

## Validação local

```bash
sh -n deploy/start.sh
cd backend
python -m scripts.close_seasons --help
python -m pytest tests/test_automatic_cycle.py tests/test_admin_automation_health.py -q
python -m pytest tests/test_season_close.py tests/test_season_rules.py -q
```

Não rode `workers.automatic_cycle` nem `close_seasons` contra o beta/produção
para testar: o ciclo executa rotinas reais (inclusive fechamento de temporada).
A abertura da T1 no beta depende da Q-141 no backend e do deploy; não antecipe
dados/temporada por script manual.

## Limitações

- Não há supervisor/restart para o processo em background: se o worker do ciclo
  morrer de forma inesperada (OOM/restart do container ou falha fora das
  rotinas), a API e o Caddy continuam no ar, mas o ciclo só volta no próximo
  restart/deploy do container. O container no Render Free também pode dormir se
  UptimeRobot e keep-alive pararem.
- O worker só é registrado no deploy depois do merge e do deploy manual do
  Render; nada aqui altera dados do beta nem cria a T1 por conta própria.
- O `docs/RUNBOOK.md` §8.1 ainda mostra `close_seasons --loop --interval 3600`
  para uso local; no container o ciclo roda a cada 300 s. `docs/index.json` não
  é regenerado por esta entrega.
