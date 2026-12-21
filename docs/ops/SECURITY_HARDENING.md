---
title: Endurecimento de segurança — checklist operacional e banco com privilégios mínimos
status: PARTIAL
domain: ops
verified_against: ffcd866
verified_at: 2026-12-18
code_paths:
  - deploy/sql/least_privilege.sql
  - deploy/start.sh
  - deploy/Caddyfile
  - render.yaml
  - Dockerfile
adr_refs: [ADR-0050, ADR-0053, ADR-0075]
supersedes: []
---

# Endurecimento de segurança — checklist operacional

Base: `origin/main` **ffcd866**, branch `security/db-least-privilege` (Q-128,
lane infra/banco). Este documento reúne o que já está implementado no código/
configuração, o que é passo manual de operação e os trade-offs conhecidos.
Nenhum deploy real, alteração no Supabase ou no Render foi executado por esta
entrega.

> **Nota (2026-12-21):** o banco de produção do beta atualmente é o **Neon**
> (role owner `neondb_owner`, database `neondb`). Onde este documento citar
> Supabase/SQL Editor/`postgres`, leia como o Postgres gerenciado atual: o
> script `deploy/sql/least_privilege.sql` é agnóstico de provedor. Para aplicar
> via `psql` use a URL owner (ex.: `psql "<owner-url>" -v ON_ERROR_STOP=1 -f
> deploy/sql/least_privilege.sql`). Em role não-superuser o `ALTER ROLE` não
> pode repetir `NOSUPERUSER` (o papel já nasce `NOSUPERUSER` no `CREATE ROLE`);
> o script já foi ajustado. No Neon o `spatial_ref_sys` pode aparecer com
> privilégio `true` na verificação 6.5 por grant `PUBLIC` da extensão PostGIS
> (dado de referência somente leitura, sem PII); `alembic_version` segue `false`.

Arquivos desta entrega:

- `deploy/sql/least_privilege.sql` — script SQL idempotente para o papel de
  aplicação `joga_app` e default privileges; inclui verificação e rollback.
- `deploy/start.sh` — `alembic upgrade head` passa a aceitar
  `JOGA_MIGRATION_DATABASE_URL` opcional (fallback para `JOGA_DATABASE_URL`),
  sem propagar a credencial de migração para `uvicorn`/workers.
- `deploy/Caddyfile` — acrescenta `Cross-Origin-Opener-Policy: same-origin`
  (comportamento condicional `?`, sem duplicar header vindo da API).
- `render.yaml` — comentário documentando a variável opcional
  `JOGA_MIGRATION_DATABASE_URL` (não altera o serviço em execução).

---

## 1. Banco (item 20): papel de aplicação com privilégios mínimos

### 1.1 Estado atual e o que muda

- O backend fala PostgreSQL direto pelo **Session pooler** do Supabase
  (`aws-1-<região>.pooler.supabase.com:5432`, `?sslmode=require`), com o papel
  `postgres.<ref>`, que resolve para o owner `postgres` (`BYPASSRLS`).
- A migração `e2f3a4b5c6d7` (ADR 0075) deixou `public` fechado para
  `PUBLIC`/`anon`/`authenticated` e habilitou **RLS sem policies** em todas as
  tabelas do app, inclusive `alembic_version`.
- `deploy/start.sh` roda `alembic upgrade head` no boot do container e depois
  sobe `uvicorn` e o worker de notificações. Hoje tudo usa a mesma URL owner.
- Esta entrega separa **runtime** de **migração por URL**:
  `JOGA_DATABASE_URL` pode ser o papel `joga_app` (DML apenas) e
  `JOGA_MIGRATION_DATABASE_URL`, quando definida, vale **somente** para o
  processo do Alembic. Sem a variável de migração, o boot continua exatamente
  como antes (fallback para `JOGA_DATABASE_URL`).

### 1.2 Papéis e privilégios

| Papel | Uso | Atributos / privilégios |
|---|---|---|
| `joga_app` (novo, manual) | `JOGA_DATABASE_URL` da API, workers e secrets dos workflows de e-mail | `LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOINHERIT BYPASSRLS`; `CONNECT` no banco (sem `CREATE`/`TEMPORARY`); `USAGE` em `public` (sem `CREATE`); `SELECT/INSERT/UPDATE/DELETE` nas tabelas atuais do app; `SELECT` em views/materialized views; `USAGE, SELECT` em sequences; `EXECUTE` em funções/procedures do app; **sem** `TRUNCATE`, `REFERENCES`, `TRIGGER`; **sem** privilégio em `alembic_version` nem em `spatial_ref_sys`. |
| `postgres` (owner, inalterado) | `JOGA_MIGRATION_DATABASE_URL` (Alembic no boot), auditoria, seed e scripts operacionais | Continua owner com `BYPASSRLS`; migrações e DDL continuam por conta dele. |
| `joga_migrator` (opcional, fase 2, **não criado**) | Futuro papel dedicado de migração | Exigiria transferir ownership de tabelas/views/sequences/funções/tipos de `public` e ajustar default privileges; ver §1.7. |
| `anon`, `authenticated`, `service_role`, `authenticator`, `supabase_admin`, `pgbouncer` | Papéis gerenciados do Supabase | **Não são alterados** pelo script. |

Default privileges concedidas para o owner atual (`postgres`) em `public`:

- `TABLES`: `SELECT, INSERT, UPDATE, DELETE` para `joga_app`;
- `SEQUENCES`: `USAGE, SELECT` para `joga_app`;
- `FUNCTIONS`: `EXECUTE` para `joga_app`.

As default privileges de `anon`/`authenticated`/`PUBLIC` continuam revogadas
conforme a ADR 0075. O script também reafirma
`REVOKE CREATE ON SCHEMA public FROM PUBLIC`.

**"Revogar" o papel usado hoje:** o runtime atual usa `postgres`, que é o owner
gerenciado do Supabase e o papel de migração; revogar privilégios dele quebraria
migrações/administração e não é o caminho. O acesso excessivo do runtime é
eliminado deixando de usar `postgres` na API/workers e passando a usar
`joga_app` (§1.4, passos 5–8). O `postgres` continua existindo apenas para DDL
e operação. Já para o `joga_app`, o script faz `REVOKE ALL` antes de conceder o
mínimo, então reaplicá-lo também limpa grants extras que alguém tenha dado ao
papel.

### 1.3 Trade-off obrigatório: `BYPASSRLS` em `joga_app`

A ADR 0075 já registrava que trocar a conexão para um papel **sem**
`BYPASSRLS` e sem policies faz toda consulta do app retornar vazio ou falhar
(INSERT viola RLS). Como a migração `e2f3a4b5c6d7` não criou policies, o
`joga_app` recebe `BYPASSRLS` de forma consciente. O ganho desta entrega é
tirar do runtime o poder de **DDL/owner/TRUNCATE** e separar a credencial de
migração; o ganho de RLS contra SQL injection no próprio backend não muda
enquanto não houver policies. Remover `BYPASSRLS` exige um desenho novo
(policies por tabela ou equivalente) aprovado em ADR — **não** remova o
atributo para "testar", isso derruba o app.

Se o `ALTER ROLE ... BYPASSRLS` falhar, o papel que executou o script não é o
owner/admin esperado (`postgres` no SQL Editor). Pare e reavalie; não troque
por um papel que não consegue aplicar o script.

### 1.4 Passo a passo manual no Supabase (dono)

Nada abaixo foi executado nesta entrega. Use uma janela combinada e nunca
cole senha/URL em ticket, chat, log ou Git.

1. **Baseline read-only.** Com a URL owner apenas na sessão (não edite `.env`):

   ```powershell
   cd backend
   $env:JOGA_DATABASE_URL="postgresql+psycopg://postgres.<ref>:<senha>@aws-1-<região>.pooler.supabase.com:5432/postgres?sslmode=require"
   .venv\Scripts\python.exe -m scripts.audit_db_security
   Remove-Item Env:JOGA_DATABASE_URL
   ```

   Esperado: exit 0, `ok=true`, `violations=[]`, `warnings=[]` (baseline da
   ADR 0075). O script é read-only e não imprime a URL.

2. **Aplicar `deploy/sql/least_privilege.sql`** no Supabase, em
   **SQL Editor** conectado como `postgres`, ou via `psql` com a URL owner.
   O script roda em transação única; se a pré-condição de owner falhar, ele
   aborta sem alterar nada. Ele é idempotente e não contém senha.

3. **Conferir as consultas da seção 6 do script** (somente leitura). Esperado:
   `joga_app` com `super/createdb/createrole/replication = false`,
   `login = true`, `bypassrls = true`; `USAGE` sim e `CREATE` não em `public`;
   `CONNECT` sim, `CREATE`/`TEMPORARY` não; todas as tabelas do app com
   `SELECT/INSERT/UPDATE/DELETE`; `TRUNCATE/REFERENCES/TRIGGER` em zero;
   `alembic_version` e `spatial_ref_sys` sem privilégio para `joga_app`;
   nenhuma membership; default privileges exatamente como em §1.2.

4. **Definir a senha de `joga_app` fora do Git.** O papel nasce sem senha.
   Prefira `psql` interativo com `\password joga_app` (não fica no histórico);
   alternativamente, defina a senha do papel pelo painel de roles do Supabase (não grave a senha no repositório).
   avulso no SQL Editor, limpando a aba/histórico em seguida. Use senha
   aleatória longa (24+ caracteres) guardada no cofre do dono. Não versione,
   não cole em ticket.

5. **Testar a conexão como `joga_app` antes de trocar o Render.** Monte a URL
   do Session pooler com o usuário `joga_app.<ref>` (confirme o formato do
   usuário para papel customizado no dashboard/Connection String do Supabase;
   se o pooler recusar o papel, pare e avalie antes de seguir). Coloque a URL
   apenas em variável de sessão e valide sem comandos destrutivos:

   ```bash
   # URL montada na sessão; nao imprime-la.
   psql "$APP_URL" -c "SELECT current_user, count(*) FROM public.users;"
   psql "$APP_URL" -c "SELECT has_schema_privilege(current_user,'public','CREATE') AS pode_ddl, has_table_privilege(current_user,'public.users','TRUNCATE') AS pode_truncate, has_table_privilege(current_user,'public.alembic_version','SELECT') AS le_alembic;"
   ```

   Esperado: o `SELECT` funciona e a segunda consulta retorna
   `false | false | false`. Também confirme uma leitura com PostGIS usada na
   descoberta (ex.: consulta de venues por distância via API, no smoke do
   passo 7). `SELECT` em `spatial_ref_sys` não é concedido; as funções usadas
   hoje (`ST_MakePoint`/`ST_Distance`/`ST_DWithin` em SRID 4326) não dependem
   dessa tabela.

6. **Configurar o Render (dashboard é a fonte da verdade).**
   - Copie o valor atual de `JOGA_DATABASE_URL` (owner) para
     `JOGA_MIGRATION_DATABASE_URL` no serviço, sem imprimir o valor.
   - Troque `JOGA_DATABASE_URL` pela URL do `joga_app` (Session pooler +
     `?sslmode=require`).
   - Dispare **Manual Deploy → Deploy latest commit** (mudar variável sozinha
     não reinicia o processo). O boot deve logar
     `migracoes: usando JOGA_MIGRATION_DATABASE_URL (papel de migracao)` e
     nunca a URL.
   - Se precisar voltar atrás: restaure `JOGA_DATABASE_URL` para a URL owner
     e redeploy (rollback operacional imediato; o script pode ser removido
     depois com o bloco de rollback da §7 do SQL).

7. **Smoke pós-troca** (o mesmo da ADR 0075 / `docs/DEPLOY_DEMO.md` §5.1):
   `/api/v1/health/ready` 200; login do jogador e do operador; `/auth/me`,
   `/me/profile`, `/catalog/sports`, `/me/tickets`, `/me/pass`, `/admin/users`
   respondendo; descoberta por raio funcionando; painel com basic auth e CSP;
   uma entrega da Outbox (drenagem inline ou `workflow_dispatch`). Nos logs do
   Render, procure qualquer `permission denied` — não deve haver. Rode também a
   auditoria com a URL owner: deve continuar exit 0 (o script não mexe em
   `anon`/`authenticated`/RLS).

8. **Secrets dos workflows do GitHub.** `email-worker.yml` e
   `email-cleanup.yml` usam `secrets.JOGA_DATABASE_URL` e só fazem DML
   (drenagem/limpeza da Outbox). Depois do Render validado, atualize o secret
   `JOGA_DATABASE_URL` do repositório para a URL do `joga_app` e rode
   `workflow_dispatch` em ambos para confirmar. Scripts operacionais
   (`alembic`, `seed_demo`, `reset_demo_venues`, `audit_db_security`,
   `verify_owner_flows` em `joga_verify` com `TRUNCATE`) continuam usando a
   URL owner em variável de sessão, nunca o secret de runtime.

9. **Registro.** Anote data, responsável e saída das consultas de verificação
   (sem URL/senha/PII) no registro operacional do dono. O `security advisor`
   do Supabase deve continuar sem novos alertas; `joga_app` não altera RLS.

### 1.5 Envs e fallback

| Variável | Onde | Comportamento |
|---|---|---|
| `JOGA_DATABASE_URL` | Render (secret), GitHub Actions (secret), `.env` local | Runtime (`uvicorn`, workers, API, workflows). Com `joga_app`, é DML-only. Local/testes continuam usando o Postgres local sem mudança. |
| `JOGA_MIGRATION_DATABASE_URL` | Render (secret **opcional**) | Quando definida e não vazia, `deploy/start.sh` a usa **somente** como `JOGA_DATABASE_URL` do comando `python -m alembic upgrade head`. Ausente ou vazia: fallback para `JOGA_DATABASE_URL` (boot antigo). |
| `JOGA_MIGRATION_DATABASE_URL` | `render.yaml` | Apenas comentário nesta entrega; o blueprint não governa o serviço em execução. |

`deploy/start.sh` faz `unset MIGRATION_DATABASE_URL JOGA_MIGRATION_DATABASE_URL`
depois das migrações, antes de subir `uvicorn` e o worker, para que os
processos filhos não herdem a credencial de migração. **Limite conhecido:** o
container ainda recebe o secret no ambiente inicial (PID 1/start.sh) e roda
tudo com o mesmo usuário `app`; um RCE no processo da API poderia, em tese,
inspecionar `/proc` do processo pai. Separação total exige rodar o Alembic
fora do container de runtime (release command/job separado, que o Render free
de um único web service não oferece) e remover a credencial owner do
container. Isso permanece como recomendação para o beta/produção.

### 1.6 O que `joga_app` não pode fazer

- Criar/alterar/excluir objetos (`CREATE` em schema/banco revogado, não é
  owner; `alembic_version` e `spatial_ref_sys` sem privilégio).
- `TRUNCATE`, `REFERENCES`, `TRIGGER`, `CREATE`, `TEMPORARY`.
- herdar papéis privilegiados (`NOINHERIT` e zero memberships; sem
  `SUPERUSER`/`CREATEDB`/`CREATEROLE`/`REPLICATION`).
- Continuarão existindo, por desenho: leitura/escrita DML em todas as tabelas
  do app e `BYPASSRLS` (ver §1.3).

### 1.7 Fase 2 opcional: `joga_migrator`

Criar um papel dedicado `joga_migrator` **não** é feito por este script. Sem
transferir a propriedade dos objetos, ele não teria DDL e não migraria nada;
transferir ~120 tabelas, views, sequences, funções e tipos/enums de `public`
para outro papel é uma mudança de catálogo ampla, que exige janela com
snapshot/backup recuperável, dry-run em transação revertida, ajuste das
default privileges do novo owner (inclusive revogar `anon`/`authenticated`) e
validação de `alembic upgrade head`/`alembic check`. O esboço está nos
comentários finais de `deploy/sql/least_privilege.sql`. Até lá, o papel de
migração é o owner `postgres` e a separação efetiva é pelas duas URLs.

---

## 2. Checklist dos 20 itens de segurança

Estados: **Implementado** (código/config no repositório), **Parcial** (parte
entregue, parte depende de passo manual ou de outra lane), **N/A** (não se
aplica ao produto atual). A triagem original está em `QUEUE_DETAILED.md`,
Q-128. A lane backend da Q-128 mexe em testes/garantias de autenticação,
webhook e CORS; onde o item depende dela, isso está indicado.

| # | Item | Estado | Evidência / observação | Ação manual |
|---|---|---|---|---|
| 1 | HTTPS/HSTS | Implementado | `deploy/Caddyfile:44-47`: `Strict-Transport-Security "max-age=31536000; includeSubDomains"` condicionado a `X-Forwarded-Proto: https`. Sem `preload` (ver §3.2). | Opcional: preload só com domínio próprio (Cloudflare), nunca em `onrender.com`. |
| 2 | CSP e headers de segurança | Implementado | `deploy/Caddyfile:55-65`: CSP estrita com `frame-ancestors 'none'`, `X-Frame-Options: DENY`, `Permissions-Policy`, `nosniff`, `Referrer-Policy: no-referrer` (condicionais para não duplicar os da API) e **COOP `same-origin`** novo (ver §3.1). | Rebuild/deploy da imagem para o COOP valer. |
| 3 | Sem CORS aberto | Implementado | API e painel na mesma origem; sem middleware CORS; `docs/DEPLOY_DEMO.md` §2: "Não adicionar CORS". | Confirmar no smoke que respostas não têm `Access-Control-Allow-Origin: *` (a lane backend adiciona teste). |
| 4 | Sem directory listing | Implementado | `deploy/Caddyfile`: `file_server` sem `browse`; SPA com `try_files {path} /index.html`; `/.well-known/assetlinks.json` só arquivo estático. | Conferir em `curl` que caminhos de diretório não devolvem listagem (`<pre>`/índice). |
| 5 | Cookies de sessão web | Implementado | `backend/app/api/v1/web_auth.py:142-167`: refresh `joga_web_refresh` `HttpOnly`, `Secure`, `SameSite=Strict`, `Path=/api/v1/auth/web`; CSRF `Secure`/`SameSite=Strict`; access só em memória. `config.py:673-683` recusa boot com `JOGA_WEB_COOKIE_SECURE=false` fora de local. | Nenhuma; `JOGA_WEB_COOKIE_SECURE=true` já no perfil demo. |
| 6 | CSRF double-submit no painel | Implementado | `web_auth.py:137-139` compara cookie `joga_web_csrf` e header `X-CSRF-Token` com `secrets.compare_digest`; exigido em `refresh` (`:486-497`) e `logout` (`:545-556`). | Nenhuma. |
| 7 | Reset/change de senha revogam sessões | Implementado | `backend/app/api/v1/email_auth.py:806` (`revoke_all` no reset) e `:843` (`revoke_others` no change); admin revoga em `admin.py:982-1015`. | Confirmar na lane backend Q-128 se novos testes cobrem. |
| 8 | Códigos OTP/e-mail: TTL curto, uso único, tentativas e cooldown | Implementado | `config.py:90-95` (TTL 300 s, 5 tentativas, cooldown 60 s, limites por hora), `:115-118` (código de e-mail 600 s, cooldown, limites); uso único gravado no receipt (`email_accounts.py:304`). | Nenhuma. |
| 9 | Login: erro genérico, verify dummy anti-timing, senha forte | Implementado | `email_accounts.py:181-213` usa `verify_dummy` para conta inexistente/sem senha; `passwords.py`: Argon2id (64 MiB, 3 iterações, 4 lanes), política 10–128 caracteres e lista de senhas comuns; erro `invalid_credentials` genérico. | Nenhuma. |
| 10 | Rate limit/lock de login e reset (429 + `Retry-After`) | Implementado | `web_auth.py:416-437` aplica `enforce_login_limits` e devolve `429 rate_limited` com `Retry-After`; `config.py:137-138` (10/15 min por e-mail, 30/15 min por IP); limites de envio de código em `:116-119`. | Lane backend Q-128 confirma/estende testes de 429 e `Retry-After`. |
| 11 | Não-enumeração em code/login/reset | Implementado | Triage Q-128: `/auth/email/code` e reset não revelam existência de conta; login com custo equivalente (`verify_dummy`) e erro genérico. | Lane backend Q-128 consolida testes de mesma forma/custo. |
| 12 | Upload de avatar: validação, reencode sem EXIF, moderação | Implementado | Triage Q-128 + `config.py:382-405`: valida tipo/pixels/bytes, reencoda JPEG 512 sem EXIF, moderação obrigatória falha fechada; storage privado (`JOGA_AVATAR_STORAGE`). | Nenhuma (app não precisa de rebuild). |
| 13 | Webhook Mercado Pago: assinatura HMAC | Parcial | Validação HMAC existente; tolerância de timestamp/anti-replay (±5 min, `mercado_pago_webhook_tolerance_seconds`) está sendo implementada pela lane backend da Q-128, fora deste worktree. Em `JOGA_ENVIRONMENT=demo`, o webhook responde 404 `webhook_disabled` (ADR 0053). | Aguardar merge da lane backend; nada manual. |
| 14 | Preços/estado calculados no servidor | Implementado | Invariante do repositório (`AGENTS.md` §3/§4: cliente envia intenção, servidor devolve estado canônico e preço); triage Q-128. | Nenhuma. |
| 15 | Limite de corpo e validação de entrada | Implementado | `backend/app/core/observability.py:89` `RequestBodyLimitMiddleware`; `config.py:46` `max_request_body_bytes=1_000_000` (1 MB); schemas Pydantic nas rotas. | Nenhuma. |
| 16 | Admin por allowlist de UUID, sem credencial default | Implementado | `config.py:352-357` `platform_admins` (vazio = ninguém é admin); `:462-480` operadores de moderação; perfil demo em `docs/DEPLOY_DEMO.md` §5.1; sem senha default. | Nenhuma. |
| 17 | Eventos de segurança e auditoria | Implementado | `backend/app/modules/identity/events.py` (`record_security_event`, detalhes sanitizados, sem PII/OTP/token em claro); retenção em `config.py:55-56` (30 dias gerais, 180 dias segurança); ações administrativas com auditoria. | Revisão periódica (§4). |
| 18 | Observabilidade, logs e revisão periódica | Parcial | Alertas derivados de `log_events` (`config.py:62-68`); logs do Render são efêmeros e sem canal externo de alerta; rotina de revisão é manual (ver §4). | Revisão periódica de segredos, backups, logs de segurança e UptimeRobot (§4). |
| 19 | IA / prompt injection / cap de IA | N/A | Não há LLM nem IA generativa no produto/backend. Se for introduzida, reabrir avaliação (prompt injection, limites de custo, segredos, dados pessoais). | Nenhuma. |
| 20 | Banco: RLS/grants e privilégios mínimos | Parcial | ADR 0075 aplicada em 2026-11-24 (RLS sem policies, `public` fechado, `security_invoker`, auditoria `scripts/audit_db_security.py` exit 0). Esta entrega acrescenta `deploy/sql/least_privilege.sql` + `JOGA_MIGRATION_DATABASE_URL` no boot. **A criação do papel `joga_app`, a senha e a troca das URLs no Render/GitHub ainda são manuais** (§1.4). | Executar §1.4 com o dono; nada aplicado no Supabase/Render por esta lane. |

---

## 3. Checagens de configuração do site/Caddy (itens 1, 14, 15, 19)

### 3.1 O que mudou no `deploy/Caddyfile`

Adicionado no bloco `header` comum a todas as respostas:

```caddyfile
?Cross-Origin-Opener-Policy "same-origin"
```

Motivo: o painel não usa `window.open`, `target="_blank"` nem popup de OAuth
(verificado em `web/src`), roda same-origin e não incorpora terceiros
(`frame-src 'none'`/`frame-ancestors 'none'`). O header isola o contexto de
navegação (mitiga XS-Leaks e abuso de `window.opener`) sem afetar o app mobile
(que não é navegador). O prefixo `?` só define se a API ainda não enviou o
header, evitando duplicação, como já é feito com `nosniff` e
`Referrer-Policy`. Nenhum CORS foi adicionado.

Validação: `caddy` não está instalado neste host, então `caddy validate` não
foi executado localmente; a sintaxe segue a mesma forma das linhas vizinhas e
o `Dockerfile` roda `caddy validate` no build. A mudança só entra em produção
no próximo rebuild/deploy da imagem — **não executado nesta entrega**.

### 3.2 HSTS e preload (opcional, com cuidado)

- O HSTS atual (`deploy/Caddyfile:44-47`) já envia `max-age=31536000;
  includeSubDomains` quando a requisição original é HTTPS. Não foi alterado.
- **Não adicione `preload` no Caddyfile nem envie `onrender.com` para a
  lista de preload:** o host do demo é subdomínio compartilhado de terceiros;
  preload é por domínio registrável e difícil de reverter (navegadores mantêm
  o domínio na lista por meses).
- Preload só faz sentido se o dono passar a usar **domínio próprio** atrás do
  Cloudflare, com HTTPS garantido em todos os subdomínios. Nesse cenário:
  1. confirmar que nenhum subdomínio roda só HTTP (incluindo futuros);
  2. manter `max-age >= 31536000` e `includeSubDomains`;
  3. só então acrescentar `preload` e enviar em
     `hstspreload.org` via Cloudflare; registrar data e responsável;
  4. rollback é lento (remover o token e esperar atualização dos navegadores).
- Alternativa intermediária: ativar HSTS no Cloudflare para o domínio próprio
  com `max-age` menor antes de pensar em preload.

### 3.3 Sem directory listing / sem CORS

- Directory listing: `deploy/Caddyfile` não tem `browse`; o `file_server` do
  SPA fica atrás de `try_files {path} /index.html` e o de `assetlinks.json`
  serve apenas o arquivo. Conferência manual no host real:
  `curl -sI "$BASE_URL/assets/"` e `curl -s "$BASE_URL/assets/" | head` — deve
  vir o SPA (ou 404 para asset inexistente), nunca um índice `<pre>` de
  diretório. `grep -n browse deploy/Caddyfile` não retorna nada.
- CORS: não existe middleware CORS no backend; o painel usa
  `credentials: "same-origin"`. Não adicionar CORS. Conferência manual:
  `curl -sI "$BASE_URL/api/v1/health/live" | grep -i access-control` não deve
  retornar nada (a lane backend Q-128 adiciona teste automatizado para ausência
  de `Access-Control-Allow-Origin` curinga).

### 3.4 Cookies/CSRF

Já implementados no backend (`web_auth.py`) e cobertos no checklist itens 5 e
6; nenhuma mudança nesta entrega. O ponto de atenção operacional é manter
`JOGA_WEB_COOKIE_SECURE=true` e `DEMO_BASIC_AUTH_HASH` apenas no Render, nunca
no Git; o gate de basic auth é opcional no demo (§`docs/DEPLOY_DEMO.md` §5).

---

## 4. Revisão periódica (rotina do dono)

Sugestão de cadência mensal ou antes de cada release importante; registrar
data, responsável e achados sem segredos/PII. Nada aqui é automático.

| Frente | O que conferir | Onde / observação |
|---|---|---|
| Segredos | `JOGA_*` e `DEMO_BASIC_AUTH_HASH` só no Render/GitHub/cofre; sem `.env` versionado; rotação de senha do banco (`docs/RUNBOOK.md` §10.2) e de `joga_app` (§1.4, usando o procedimento de rotação do cabeçalho do SQL); revisar acessos de quem tem dashboard. | Render → Environment; GitHub → Secrets; Supabase → Database. |
| Banco / Supabase | Security Advisor sem alertas novos; `audit_db_security` exit 0 com URL owner; Data API/Storage/Auth do Supabase desligados no dashboard (pendente desde a ADR 0075); conferir se `joga_app` continua sem DDL/TRUNCATE e se novas migrações concederam default privileges corretas. | Rodar `python -m scripts.audit_db_security` (§1.4) e as consultas da §6 de `least_privilege.sql`. |
| Backups | Hoje o Supabase free não tem backup automático confiável; antes de migração que altere dados, gerar export/snapshot manual se possível e registrar a limitação. Produção exige plano pago/PITR. | `docs/DEPLOY_DEMO.md` §12; ADR 0075 (sem snapshot dedicado). |
| Logs de segurança | Revisar tendência de 401/403/429, falhas de login, `refresh_reuse_detected`, bloqueios de cadastro e alertas derivados de `log_events` (`config.py:62-68`); logs do Render são efêmeros (guardar evidência sem PII se necessário). | Tabelas de eventos de segurança/observabilidade via SQL owner; painel/logs do Render. |
| UptimeRobot | Monitor existente `GET /api/v1/health/live` a cada 5 min com alerta por e-mail ativo; confirmar que continua `up` e que o contato de e-mail está válido. É monitor de disponibilidade, não de segurança. | `docs/DEPLOY_DEMO.md` §10. |
| Dependências/infra | Revisar alertas de dependências do GitHub, imagens base (Node/Python/Caddy) e permissões de colaboradores; não desativar testes/checks de segurança para "passar". | GitHub → Dependabot/Security; Render/Caddy. |

---

## 5. Validações executadas nesta entrega

- `sh -n deploy/start.sh` via Git Bash (`C:\Program Files\Git\usr\bin\sh.exe`):
  sintaxe OK.
- `deploy/sql/least_privilege.sql`: revisão estática de sintaxe PostgreSQL e
  dos DO blocks (sem `psql`/Postgres local neste host; **não executado** contra
  banco real, local ou Supabase). Nenhuma conexão com Supabase/Render foi
  feita.
- `deploy/Caddyfile`: revisão manual; `caddy` ausente neste host, então
  `caddy validate` fica para o build da imagem/ambiente com Caddy.
- `render.yaml`: alteração apenas em comentário; sem deploy.
- Nenhum código de `mobile/`, `web/src/` ou `backend/app/` foi alterado; nenhum
  segredo, connection string real ou valor sensível foi incluído nos arquivos.

## 6. Rollback desta entrega

- **`JOGA_MIGRATION_DATABASE_URL`:** remover a variável e redeployar restaura o
  boot antigo (migração usa `JOGA_DATABASE_URL`). Se o Render já estiver com
  `JOGA_DATABASE_URL` = `joga_app`, restaurar primeiro a URL owner.
- **`joga_app`:** voltar `JOGA_DATABASE_URL` para a URL owner e reiniciar;
  opcionalmente remover o papel com o bloco comentado da §7 do SQL (depois de
  apagar as default privileges e sem sessões ativas). Não rodar
  `alembic downgrade` contra o Supabase.
- **Caddyfile:** reverter a linha do COOP e rebuildar a imagem; os demais
  headers permanecem.
