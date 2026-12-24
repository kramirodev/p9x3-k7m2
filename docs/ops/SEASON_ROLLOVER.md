---
title: Virada automática de temporada no container (Render)
status: IMPLEMENTED
domain: ops
verified_against: ebc0730
verified_at: 2026-12-24
code_paths:
  - deploy/start.sh
  - backend/scripts/close_seasons.py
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
  `SEASON_RULES_V2_FROM` pode ser ajustado pela Q-141. Este branch (Q-140, base
  `ebc0730`) contém só o worker no `start.sh`; a mudança de nomes/regra vem da
  Q-141 no backend.
- Nas temporadas novas (T1 em diante), `ensure_season_rules` cria
  `season_rules` (teto de 500 XP/dia, total de 2.400 XP, 11 níveis) e
  `seed_season_track` semeia a trilha nova (limiares de 218 a 2.400 XP, cards
  reais e insígnia de fundador).

## Virada automática no `start.sh`

- `deploy/start.sh` roda em `/app/backend`, roda `alembic upgrade head` com o
  papel de migração e faz `unset MIGRATION_DATABASE_URL JOGA_MIGRATION_DATABASE_URL`
  antes de subir API e workers. O worker de temporada é iniciado depois do
  uvicorn e do worker de notificações, antes do `exec caddy`:

  ```sh
  python -m scripts.close_seasons --loop --interval 600 &
  ```

- `backend/scripts/close_seasons.py` aceita `--loop` e `--interval` (inteiro
  positivo; `600` = 10 min). Ele usa `JOGA_DATABASE_URL` (papel `joga_app`,
  somente DML), não precisa de URL de migração/owner nem de nova migração, e
  não requer secrets novos.
- Roda em background no mesmo web service do Render (Caddy + uvicorn + worker
  de notificações + worker de temporada), sem serviço extra e sem consumir
  outra cota do Render. Se o processo falhar ou morrer, o container continua
  servindo API e painel; o loop existente captura exceções por execução,
  registra `log_job` (`season.close` iniciado/finalizado/falho) e repete a cada
  intervalo.
- A cada ciclo `run_once` chama `close_expired_season`, refaz snapshots de
  temporadas fechadas e expira lotes de ingressos vencidos (`expire_due`).
  Enquanto a temporada vigente não expirou, o ciclo é no-op para temporadas
  (não fecha nem cria nada), mas ainda registra o job e expira lotes vencidos.
- Na virada, `close_expired_season` fecha a temporada expirada (a **2026-Q4**
  legada, na primeira vez), chama `seed_current_season` + `seed_season_track` e
  abre a **T1 (Temporada 1)** com a trilha nova; as viradas seguintes abrem
  **T2, T3...**. Com a decisão do dono, a T1 começa em **2026-12-24** (a Q-141
  no backend ajusta a regra para essa sequência). O intervalo de 600 s limita o
  gap sem temporada ativa a ~10 min (mais o tempo de uma execução); até o
  worker rodar, `/progress/track` pode responder `season_not_found`. O
  intervalo maior que 5 min evita consultar o Neon o tempo todo; cada ciclo
  ainda toca o banco (`log_job` grava `log_events`), então o Neon é despertado
  a cada ~10 min.

## Container acordado no beta

- No beta, o monitor **UptimeRobot** (`GET /api/v1/health/live` a cada 5 min,
  `docs/DEPLOY_DEMO.md` §10) mantém o container do Render Free acordado, junto
  com o workflow keep-alive (`.github/workflows/keepalive.yml`, Q-139). Sem
  tráfego, o Render Free dorme após 15 min e o worker para junto com o
  container; ao acordar, o próximo boot reinicia o worker e o loop roda
  imediatamente.
- O ping de `/health/live` não consulta o banco; quem consulta é o worker de
  temporada a cada 600 s.

## Validação local

```bash
sh -n deploy/start.sh
cd backend
python -m scripts.close_seasons --help
python -m pytest tests/test_season_close.py tests/test_season_rules.py -q
```

Não rode `close_seasons` contra o beta/produção para testar: o modo
`--loop`/sem `--loop` executa o fechamento real. A abertura da T1 no beta
depende da Q-141 no backend e do deploy; não antecipe dados/temporada por
script manual.

## Limitações

- Não há supervisor/restart para o processo em background: se ele morrer de
  forma inesperada (por exemplo, o banco indisponível exatamente no `log_job`
  antes do `try`, ou OOM/restart do container), a API e o Caddy continuam no
  ar, mas o worker de temporada só volta no próximo restart/deploy do
  container. O container no Render Free também pode dormir se UptimeRobot e
  keep-alive pararem.
- O worker só é registrado no deploy depois do merge e do deploy manual do
  Render; nada aqui altera dados do beta nem cria a T1 por conta própria.
- O `docs/RUNBOOK.md` §8.1 ainda mostra o comando local com `--interval 3600`;
  no container o intervalo é `600`. `docs/index.json` não é regenerado por
  esta entrega.
