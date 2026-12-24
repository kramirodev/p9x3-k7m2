---
title: Keep-alive do Render Free (joga-beta)
status: IMPLEMENTED
domain: ops
verified_against: 43d67b8
verified_at: 2026-12-23
code_paths:
  - .github/workflows/keepalive.yml
  - backend/app/api/v1/health.py
adr_refs: []
supersedes: []
---

# Keep-alive do Render Free (joga-beta)

Mantém o serviço web `joga-beta` no Render Free acordado para evitar o cold
start (~1 min) que atrapalha o login no app. O Render Free dorme após 15 min
sem tráfego; um workflow do GitHub Actions faz `GET` no endpoint público de
liveness a cada 5 min.

## Como funciona

- Workflow: `.github/workflows/keepalive.yml`.
- Gatilhos: `schedule` (`cron: "*/5 * * * *"`, mínimo do GitHub Actions) e
  `workflow_dispatch` para teste manual.
- Job único em `ubuntu-latest`, `timeout-minutes: 3`, sem checkout e sem
  dependências: só `curl`.
- Requisição: `GET https://joga-beta.onrender.com/api/v1/health/live` com
  `--max-time 90`, `--connect-timeout 20`, `--retry 2`, `--retry-delay 10`,
  `--retry-all-errors` e User-Agent identificável (`joga-keepalive/1.0`).
- O passo falha (exit 1 e anotação `::error::`) se o `curl` retornar erro ou se
  o HTTP final for diferente de `200`. O log mostra `curl_exit`, status HTTP,
  tempo e corpo da resposta.
- `permissions: contents: read` e nenhum secret/token: o endpoint é público.
- `concurrency` no grupo `keepalive-beta` com `cancel-in-progress: false` evita
  execuções simultâneas sem cancelar um ping em andamento.

## Por que `/health/live` e não `/health/ready`

`GET /api/v1/health/live` (`backend/app/api/v1/health.py`) apenas devolve
`{"status":"ok"}` e não verifica dependências externas. Já
`GET /api/v1/health/ready` executa `database.check()` no PostgreSQL: usar esse
endpoint no keep-alive manteria o Neon (Postgres gerenciado) consultado e
acordado sem necessidade. O health check do Render continua usando
`/api/v1/health/ready`, que é outro fluxo.

O caminho `/api/v1/health/*` já é aberto sem basic auth no Caddy
(`deploy/Caddyfile`), então o ping não precisa de credenciais.

## Orçamento e trade-offs

- **Frequência:** 5 min é o menor intervalo de cron do GitHub Actions e fica
  abaixo dos 15 min de spin-down do Render Free. O cron é best-effort: em pico
  pode atrasar (na prática, alguns minutos). Se um atraso maior deixar o
  serviço dormir, o próximo ping o acorda; o cold start de ~1 min é coberto
  por `--max-time 90` e pelos retries, e o job inteiro é limitado a 3 min.
- **GitHub Actions:** repositório público não consome cota paga de minutos.
- **Render Free:** a cota é de 750 h/mês por workspace. Um único serviço
  ligado 24/7 consome 672 h em fevereiro (28 dias), 720 h em mês de 30 dias e
  **744 h em mês de 31 dias**, dentro das 750 h. Premissa: não há outros
  serviços ativos no workspace dividindo essa cota; se houver, o total pode
  ultrapassar 750 h e o Render pode suspender serviços. O keep-alive troca a
  economia de horas por disponibilidade sem cold start — o serviço fica
  ligado o mês inteiro.
- **Sem secrets:** o workflow não usa credenciais, banco, deploy nem API do
  Render; não há nada a rotacionar. Não adicione secrets a ele.

## Operação

- Após o merge no branch padrão, o `schedule` passa a rodar sozinho. Antes
  disso (ou para testar), use **Actions → Keep-alive Render (joga-beta) → Run
  workflow**; o `workflow_dispatch` só aparece na aba Actions depois que o
  workflow existe no branch padrão.
- Teste manual equivalente fora do GitHub:

  ```bash
  curl -sS -i --max-time 90 \
    -A 'joga-keepalive/1.0 (GitHub Actions; kramirodev/p9x3-k7m2)' \
    https://joga-beta.onrender.com/api/v1/health/live
  ```

- Se o host do serviço mudar, ajuste `KEEPALIVE_URL` no job (e este documento).

## Limitações

- Não é monitoramento: só verifica liveness HTTP 200; não testa banco, login
  nem funcionalidades.
- Não substitui o health check `/api/v1/health/ready` do Render nem o deploy.
- O GitHub desabilita workflows agendados em repositório público após 60 dias
  sem atividade no repositório; se isso acontecer, reative-o nas Actions (e o
  Render volta a dormir enquanto o cron estiver parado).
- Se o Render alterar o limite de spin-down ou a cota do plano Free, revise a
  frequência e o orçamento acima.
- `docs/index.json` não é regenerado por esta entrega; o doc entra no mapa
  quando o script de índice for rodado.
