---
title: Deploy e build
status: IMPLEMENTED
domain: ops
verified_against: 23a5dcc
verified_at: 2026-12-05
code_paths:
  - deploy
  - Dockerfile
  - render.yaml
  - mobile/app.json
adr_refs: [ADR-0028, ADR-0053]
supersedes: []
---

# Deploy e build

Síntese de `docs/DEPLOY_DEMO.md` e `docs/BUILD_ANDROID.md`.
O passo a passo local está em `docs/ops/RUNBOOK.md`.

## Deploy de demonstração

- Um único serviço web Docker (`Dockerfile`, `render.yaml`) serve API e painel na mesma
  origem.
- `deploy/start.sh` roda `alembic upgrade head` e sobe `uvicorn app.main:app`; em seguida
  inicia `python -m workers.notification_dispatch`.
- Banco: PostgreSQL/PostGIS externo; variáveis em `.env` (nunca versionado).
- E-mail transacional tem workflow próprio em `.github/workflows/email-worker.yml`.
- Modo demo: `JOGA_DEMO_MODE`/flags equivalentes, sem PSP real (ADR 0053).

## Painel web fora do Render (Q-201/#461) — decisão atual

O painel web **continua no mesmo container Docker/Caddy do Render, junto com a API**. Servir o estático no Cloudflare Pages (`*.pages.dev`, projeto sem Functions e sem domínio próprio) foi avaliado e **não foi adotado com segurança** enquanto a sessão do painel depender do desenho same-origin atual:

- `web/src/lib/api.ts` usa `API_BASE="/api/v1"` e `credentials: "same-origin"`; o refresh é cookie `HttpOnly` `SameSite=Strict` em `Path=/api/v1/auth/web` e o CSRF é cookie de duplo envio lido por `document.cookie` no mesmo host; a API não envia CORS (há teste garantindo ausência de CORS aberto).
- `pages.dev` e `joga-beta.onrender.com` são cross-site. O navegador exigiria `SameSite=None; Secure` nos cookies, CORS com credenciais e origem exata, e o cookie CSRF de `onrender.com` não seria legível pelo JavaScript de `pages.dev`; cookies de terceiros são bloqueados por Safari/ITP, Firefox ETP e modos privados, derrubando a sessão ao recarregar.
- O redirect Google do painel precisaria de `https://<projeto>.pages.dev/login` cadastrado no client Web do Google Cloud (ação do dono/coordenação; o login Google do app não muda).
- Passkeys: o painel não tem fluxo de passkey no código hoje; `JOGA_WEBAUTHN_RP_ID`/`JOGA_WEBAUTHN_ORIGIN_WEB` atendem às passkeys do app/elementos existentes no host do Render. Trocar esses valores para `pages.dev` quebraria passkeys já registradas; se o painel ganhar passkey em outro domínio, será preciso RP ID/origem própria e nova decisão.
- `/baixar`, `/baixar/32` e `/.well-known/assetlinks.json` continuam no domínio do Render (o app e o Credential Manager usam esse endereço).

Alternativas seguras para retomar o Pages mais tarde (exigem decisão da coordenação/dono; nenhuma foi aplicada):

1. **Cloudflare Pages + Functions/Worker proxy** `/api/*` → `https://joga-beta.onrender.com/api/*`: painel e API passam a ser same-origin em `*.pages.dev` (sem CORS nem cookie de terceiro); o plano gratuito cobre o uso pequeno, mas o escopo original pedia projeto estático "sem Functions" e é preciso validar proxy de WebSocket, `X-Forwarded-*`, rate limit por IP e cadastrar `https://<projeto>.pages.dev/login` no Google Cloud.
2. **Domínio próprio same-site** (ex.: `painel.<dominio>` e `api.<dominio>` ou proxy reverso no mesmo host): cookies no domínio registrável, sem bloqueio de terceiros; exige comprar/configurar domínio (fora do escopo aprovado) e planejar passkeys.
3. **Manter no Render e reduzir bytes** (feito nesta issue): subset da fonte de ícones, WebP nas imagens do login, `encode zstd gzip` no Caddy e cache imutável de assets com hash.

### O que foi feito no Render (Q-201, sem mudar design/fluxo/textos)

- `web/public/fonts/MaterialSymbolsOutlined.woff2`: 4.029.180 → 22.248 bytes (subset com os 21 nomes usados: `corporate_fare`, `space_dashboard`, `event_available`, `account_balance_wallet`, `gavel`, `group`, `trophy`, `stadium`, `account_balance`, `insights`, `history`, `monitoring`, `autorenew`, `settings`, `shield_lock`, `logout`, `light_mode`, `dark_mode`, `brightness_auto`, `expand_more`, `check_circle`; `emoji_events` é ligadura para `trophy`). Regeneração com `pyftsubset` está em `web/README.md`.
- `web/public/login/quadra-light.webp` e `arena-dark.webp`: q90, 43.448 e 44.530 bytes (antes dois JPGs de 91.160 e 90.502 bytes).
- `deploy/Caddyfile`: `encode zstd gzip`; `Cache-Control` de `/assets/*` (`public, max-age=31536000, immutable`), mídia fixa (`public, max-age=604800`) e documento SPA/outras rotas (`no-cache`); `/assets/*` ausente retorna 404 (sem fallback para `index.html`); API e `/baixar*` não recebem os headers de cache do painel.
- Build do painel (`web/dist`): 5.208.864 → 1.105.250 bytes (raw); com gzip nos textos, ≈440 KB para o conjunto completo dos arquivos (a maioria só é baixada sob demanda pelas rotas lazy). Não há mudança de telas, textos, fluxo ou regra de negócio.

Para reproduzir: `cd web && pnpm install --frozen-lockfile && pnpm build`; `caddy validate --config deploy/Caddyfile --adapter caddyfile` (com `basic-auth.caddyfile` presente no diretório do config ou em `/etc/caddy`); os gates `pnpm lint`, `pnpm format:check`, `pnpm typecheck`, `pnpm test` e `pnpm build` são os da web.

## Build Android

- Build local exige JDK 17 e Android SDK em `.tools/`.
- Caminho curto para evitar MAX_PATH no Windows.
- Alvo `arm64-v8a` para o APK de demonstração.
- Assinatura de demo; não usar credenciais reais em teste.
- Guarda de URL/ambiente para não apontar build de demo para produção.

## Download direto do APK (rotas ocultas)

- `GET /baixar` (arm64, 64 bits) e `GET /baixar/32` (armv7, 32 bits) são públicos,
  sem autenticação e sem basic auth do painel; o `deploy/Caddyfile` encaminha as
  duas rotas ao backend antes do fallback da SPA.
- Sem `JOGA_ANDROID_DOWNLOAD_URL_ARM64` / `JOGA_ANDROID_DOWNLOAD_URL_ARMV7` (ou
  com valor vazio), respondem `204` sem corpo.
- Com a variável preenchida (exige `https://`), respondem `302` com `Location`
  direto para o APK e `Cache-Control: no-store`, sem página intermediária.
- Para APK no Google Drive, use o link direto
  `https://drive.google.com/uc?export=download&id=<ID_DO_ARQUIVO>`.
- As URLs podem conter token de compartilhamento: configure no ambiente/secret
  manager e nunca versione o valor real em `.env` ou no Git.

## Limitações

- Não há worker service declarado no `render.yaml`; o worker sobe dentro do container.
- Push real depende de `JOGA_EXPO_PUSH_URL`; sem ele, nada é enviado.
- O painel web de produção continua no mesmo serviço Docker do Render (sem ambiente dedicado separado); o Cloudflare Pages sem Functions não foi adotado por causa de cookies/CSRF/CORS cross-site e passkeys (Q-201, ver seção acima).
- Dinheiro real permanece bloqueado até 14B e pareceres.

## Referências

- Runbook: `docs/ops/RUNBOOK.md`.
- Setup do mapa de código: `docs/development/SETUP.md`.
- Arquivos integrais: `docs/DEPLOY_DEMO.md`, `docs/BUILD_ANDROID.md`.
