-- =============================================================================
-- JOGA - privilegios minimos no PostgreSQL (Q-128, item 20)
-- =============================================================================
-- Agnóstico de provedor: funciona em Postgres gerenciado (Neon, Supabase etc.).
-- No beta atual (Neon): owner `neondb_owner`, database `neondb`. Em role
-- nao-superuser o ALTER ROLE nao pode repetir NOSUPERUSER (o papel ja nasce
-- NOSUPERUSER no CREATE ROLE); por isso o ALTER abaixo nao o menciona.
--
-- Objetivo
-- --------
-- Criar/reafirmar o papel de LOGIN `joga_app`, usado pela API e pelos workers
-- em runtime, com o minimo necessario para operar:
--   * CONNECT no banco atual (sem CREATE/TEMPORARY);
--   * USAGE no schema `public` (sem CREATE/DDL);
--   * SELECT/INSERT/UPDATE/DELETE nas tabelas atuais do app em `public`
--     (sem TRUNCATE, REFERENCES, TRIGGER);
--   * SELECT nas views/materialized views atuais do app;
--   * USAGE, SELECT nas sequences atuais do app;
--   * EXECUTE nas funcoes/procedures atuais do app;
--   * default privileges para objetos futuros criados pelo papel de migracao
--     (hoje o owner `postgres`, que executa o Alembic).
--
-- O papel de migracao NAO e `joga_app`: o Alembic continua rodando com o papel
-- owner (`postgres` no Supabase) via `JOGA_MIGRATION_DATABASE_URL` no boot
-- (ver deploy/start.sh e docs/ops/SECURITY_HARDENING.md). A separacao entre
-- runtime e DDL fica pelas duas URLs; um papel dedicado `joga_migrator` e uma
-- fase opcional descrita nos comentarios no fim deste arquivo.
--
-- Onde e como rodar
-- -----------------
-- No Supabase: Dashboard -> SQL Editor, conectado como `postgres` (owner das
-- tabelas do app e com CREATEROLE/BYPASSRLS), ou via `psql` com a URL do papel
-- owner. NAO rode como `anon`, `authenticated`, `service_role` ou `joga_app`.
-- O script e idempotente: pode ser reaplicado; a senha existente e preservada.
-- Tudo roda em uma transacao; se qualquer passo falhar, nada e aplicado.
--
-- Senha (NAO esta neste arquivo)
-- ------------------------------
-- O papel nasce SEM senha. Depois de aplicar este script, defina a senha uma
-- vez, fora do Git, e so entao troque `JOGA_DATABASE_URL` no Render/GitHub:
--   * psql interativo (recomendado): `\password joga_app` (nao fica no historico)
--   * ou, no SQL Editor: defina a senha do papel pelo painel de roles do
--     Supabase (nao grave a senha neste arquivo nem no Git).
--     e limpe a aba/historico do editor depois.
-- Rotacao: repita o ALTER ROLE, atualize a URL no Render/GitHub, reinicie o
-- servico e confirme que a senha antiga nao autentica mais.
--
-- Supabase: papeis gerenciados
-- -----------------------------
-- O script NAO altera `postgres`, `anon`, `authenticated`, `service_role`,
-- `authenticator`, `supabase_admin`, `pgbouncer` nem objetos de extensao
-- (`spatial_ref_sys`, funcoes do PostGIS). Ele so cria/ajusta `joga_app` e
-- concede a ela privilegios em objetos de `public` cujo dono e o papel atual.
-- `anon`/`authenticated` continuam fechados pelo endurecimento da ADR 0075.
--
-- RLS e BYPASSRLS (decisao consciente)
-- ------------------------------------
-- A migracao da ADR 0075 (e2f3a4b5c6d7) habilitou RLS em todas as tabelas do
-- app SEM policies. O owner `postgres` ignora RLS por atributo BYPASSRLS. Um
-- papel sem BYPASSRLS e sem policies leria zero linhas e falharia em INSERT:
-- a aplicacao pararia por completo. Por isso `joga_app` recebe BYPASSRLS
-- (continua NOSUPERUSER, NOCREATEDB, NOCREATEROLE, NOREPLICATION, NOINHERIT,
-- sem DDL e sem TRUNCATE). Remover BYPASSRLS exige criar policies explicitas
-- por tabela ou outro desenho aprovado em ADR; nao remova o atributo sem isso.
--
-- Rollback
-- --------
-- O rollback seguro e operacional: voltar `JOGA_DATABASE_URL` para a URL do
-- papel owner/migrador e reiniciar o servico. Para remover o papel depois de
-- nao haver mais sessoes com ele, veja o bloco comentado no fim do arquivo.
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. Pre-condicao: rodar como dono dos objetos do app em `public`
-- -----------------------------------------------------------------------------
DO $lp$
DECLARE
    estranhos text;
BEGIN
    SELECT string_agg(
               format(
                   '%I.%I (tipo %s, dono %I)',
                   n.nspname,
                   c.relname,
                   c.relkind,
                   pg_get_userbyid(c.relowner)
               ),
               ', '
               ORDER BY c.relname
           )
      INTO estranhos
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public'
       AND c.relkind IN ('r', 'p', 'v', 'm', 'S')
       AND c.relname <> 'spatial_ref_sys'
       AND pg_get_userbyid(c.relowner) <> current_user
       AND NOT EXISTS (
           SELECT 1
             FROM pg_depend d
            WHERE d.classid = 'pg_class'::regclass
              AND d.objid = c.oid
              AND d.deptype = 'e'
       );

    IF estranhos IS NOT NULL THEN
        RAISE EXCEPTION
            'least_privilege.sql: rode como dono dos objetos do app em public (papel atual: %). Objetos de outro dono: %',
            current_user,
            estranhos;
    END IF;
END
$lp$;

-- -----------------------------------------------------------------------------
-- 2. Papel de aplicacao: `joga_app`
-- -----------------------------------------------------------------------------
DO $lp$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'joga_app') THEN
        -- Nasce NOLOGIN e sem senha; o ALTER ROLE abaixo liga o LOGIN e a senha
        -- e definida fora do Git antes da primeira conexao.
        CREATE ROLE joga_app NOLOGIN;
        RAISE NOTICE 'joga_app criado; defina a senha fora do Git antes de conectar';
    ELSE
        RAISE NOTICE 'joga_app ja existe: atributos reafirmados, senha preservada';
    END IF;
END
$lp$;

-- Atributos seguros reafirmados a cada execucao (sem clausula de senha: preserva a atual).
-- BYPASSRLS e necessario por causa da ADR 0075 (RLS sem policies); veja o
-- cabecalho. Se este ALTER falhar por falta de BYPASSRLS/CREATEROLE, o papel
-- atual nao e o owner/admin esperado (`postgres`): pare e reavalie, nao
-- remova BYPASSRLS para "fazer passar".
ALTER ROLE joga_app WITH
    LOGIN
    NOCREATEDB
    NOCREATEROLE
    NOREPLICATION
    NOINHERIT
    BYPASSRLS;

-- -----------------------------------------------------------------------------
-- 3. Banco e schema: so conectar e usar `public`, sem criar nada
-- -----------------------------------------------------------------------------
DO $lp$
DECLARE
    db name := current_database();
BEGIN
    EXECUTE format('REVOKE ALL PRIVILEGES ON DATABASE %I FROM joga_app', db);
    EXECUTE format('GRANT CONNECT ON DATABASE %I TO joga_app', db);
END
$lp$;

REVOKE ALL PRIVILEGES ON SCHEMA public FROM joga_app;
GRANT USAGE ON SCHEMA public TO joga_app;
-- Reafirma o fechamento da ADR 0075: PUBLIC nao cria objetos em `public`.
REVOKE CREATE ON SCHEMA public FROM PUBLIC;

-- -----------------------------------------------------------------------------
-- 4. Tabelas, views, sequences e rotinas atuais de `public`
-- -----------------------------------------------------------------------------
-- Percorre somente objetos de `public` cujo dono e o papel atual e que nao
-- pertencem a extensoes. `spatial_ref_sys` e funcoes do PostGIS ficam intactos.
-- `alembic_version` e controle do Alembic: fica sem nenhum privilegio para
-- `joga_app` (o revoke abaixo tambem limpa grants antigos, se houver).
DO $lp$
DECLARE
    rel record;
BEGIN
    FOR rel IN
        SELECT c.oid,
               c.relkind,
               c.relname,
               format('%I.%I', n.nspname, c.relname) AS qualified_name
          FROM pg_class c
          JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = 'public'
           AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
           AND pg_get_userbyid(c.relowner) = current_user
           AND NOT EXISTS (
               SELECT 1
                 FROM pg_depend d
                WHERE d.classid = 'pg_class'::regclass
                  AND d.objid = c.oid
                  AND d.deptype = 'e'
           )
         ORDER BY n.nspname, c.relname
    LOOP
        EXECUTE format(
            'REVOKE ALL PRIVILEGES ON TABLE %s FROM joga_app',
            rel.qualified_name
        );

        IF rel.relname = 'alembic_version' THEN
            -- Controle de migracao: apenas o papel de migracao acessa.
            CONTINUE;
        ELSIF rel.relkind IN ('r', 'p') THEN
            EXECUTE format(
                'GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE %s TO joga_app',
                rel.qualified_name
            );
        ELSIF rel.relkind IN ('v', 'm') THEN
            EXECUTE format(
                'GRANT SELECT ON TABLE %s TO joga_app',
                rel.qualified_name
            );
        END IF;
        -- Foreign tables ('f') ficam apenas com o REVOKE.
    END LOOP;
END
$lp$;

DO $lp$
DECLARE
    seq record;
BEGIN
    FOR seq IN
        SELECT format('%I.%I', n.nspname, c.relname) AS qualified_name
          FROM pg_class c
          JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = 'public'
           AND c.relkind = 'S'
           AND pg_get_userbyid(c.relowner) = current_user
           AND NOT EXISTS (
               SELECT 1
                 FROM pg_depend d
                WHERE d.classid = 'pg_class'::regclass
                  AND d.objid = c.oid
                  AND d.deptype = 'e'
           )
         ORDER BY n.nspname, c.relname
    LOOP
        EXECUTE format(
            'REVOKE ALL PRIVILEGES ON SEQUENCE %s FROM joga_app',
            seq.qualified_name
        );
        EXECUTE format(
            'GRANT USAGE, SELECT ON SEQUENCE %s TO joga_app',
            seq.qualified_name
        );
    END LOOP;
END
$lp$;

DO $lp$
DECLARE
    routine record;
BEGIN
    FOR routine IN
        SELECT format(
                   '%I.%I(%s)',
                   n.nspname,
                   p.proname,
                   pg_get_function_identity_arguments(p.oid)
               ) AS signature
          FROM pg_proc p
          JOIN pg_namespace n ON n.oid = p.pronamespace
         WHERE n.nspname = 'public'
           AND p.prokind IN ('f', 'p')
           AND pg_get_userbyid(p.proowner) = current_user
           AND NOT EXISTS (
               SELECT 1
                 FROM pg_depend d
                WHERE d.classid = 'pg_proc'::regclass
                  AND d.objid = p.oid
                  AND d.deptype = 'e'
           )
         ORDER BY n.nspname, p.proname, p.oid
    LOOP
        EXECUTE format(
            'REVOKE ALL PRIVILEGES ON ROUTINE %s FROM joga_app',
            routine.signature
        );
        EXECUTE format(
            'GRANT EXECUTE ON ROUTINE %s TO joga_app',
            routine.signature
        );
    END LOOP;
END
$lp$;

-- -----------------------------------------------------------------------------
-- 5. Default privileges para objetos futuros criados pelo papel de migracao
-- -----------------------------------------------------------------------------
-- Hoje o Alembic roda como o owner `postgres` (o mesmo papel que executa este
-- script). Novas tabelas/sequences/funcoes criadas por ele em `public` passam a
-- conceder o necessario a `joga_app` automaticamente. As default privileges de
-- `anon`/`authenticated`/`PUBLIC` continuam revogadas pela ADR 0075.
-- Observacao: ON TABLES tambem vale para views futuras; views novas devem ser
-- revisadas na migracao (esperado: leitura, `security_invoker=true`).
DO $lp$
DECLARE
    dono name := current_user;
BEGIN
    EXECUTE format(
        'ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public REVOKE ALL ON TABLES FROM joga_app',
        dono
    );
    EXECUTE format(
        'ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO joga_app',
        dono
    );
    EXECUTE format(
        'ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public REVOKE ALL ON SEQUENCES FROM joga_app',
        dono
    );
    EXECUTE format(
        'ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO joga_app',
        dono
    );
    EXECUTE format(
        'ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM joga_app',
        dono
    );
    EXECUTE format(
        'ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO joga_app',
        dono
    );
END
$lp$;

COMMIT;

-- =============================================================================
-- 6. Verificacao (somente leitura) - rode depois do COMMIT
-- =============================================================================
-- Esperado em todas:
--   * atributos: super/createdb/createrole/replication = false, login = true,
--     bypassrls = true;
--   * public: usage = true, create = false para joga_app; anon/authenticated
--     com usage = false e create = false;
--   * banco: connect = true, create = false, temp = false;
--   * tabelas do app: SELECT/INSERT/UPDATE/DELETE em todas; TRUNCATE,
--     REFERENCES e TRIGGER em zero; `alembic_version` e `spatial_ref_sys` sem
--     privilegio algum;
--   * sequences: USAGE em todas, UPDATE em zero;
--   * memberships: zero linhas (joga_app nao herda outro papel);
--   * default privileges: TABLES (SELECT/INSERT/UPDATE/DELETE), SEQUENCES
--     (SELECT/USAGE) e FUNCTIONS (EXECUTE) para joga_app, sem outros privilegios.

-- 6.1 Atributos do papel (e do papel owner atual; papeis gerenciados como
-- postgres/anon/authenticated/service_role podem nao existir fora do Supabase).
SELECT rolname,
       rolsuper,
       rolcreatedb,
       rolcreaterole,
       rolcanlogin,
       rolreplication,
       rolbypassrls
  FROM pg_roles
 WHERE rolname IN ('joga_app', current_user)
 ORDER BY rolname;

-- 6.2 Schema public: joga_app com USAGE e sem CREATE (o owner atual mantem seus privilegios).
SELECT r.rolname,
       has_schema_privilege(r.rolname, 'public', 'USAGE') AS usage,
       has_schema_privilege(r.rolname, 'public', 'CREATE') AS create
  FROM (VALUES ('joga_app'), (current_user)) AS r(rolname)
 ORDER BY r.rolname;

-- 6.3 Banco atual.
SELECT has_database_privilege('joga_app', current_database(), 'CONNECT') AS connect,
       has_database_privilege('joga_app', current_database(), 'CREATE') AS create,
       has_database_privilege('joga_app', current_database(), 'TEMPORARY') AS temp;

-- 6.4 Tabelas do app: cobertura de DML e ausencia de privilegios destrutivos.
WITH app_tables AS (
    SELECT c.oid, c.relname
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public'
       AND c.relkind IN ('r', 'p')
       AND c.relname NOT IN ('alembic_version', 'spatial_ref_sys')
       AND pg_get_userbyid(c.relowner) = current_user
       AND NOT EXISTS (
           SELECT 1
             FROM pg_depend d
            WHERE d.classid = 'pg_class'::regclass
              AND d.objid = c.oid
              AND d.deptype = 'e'
       )
)
SELECT count(*) AS tabelas_app,
       count(*) FILTER (WHERE has_table_privilege('joga_app', oid, 'SELECT')) AS com_select,
       count(*) FILTER (WHERE has_table_privilege('joga_app', oid, 'INSERT')) AS com_insert,
       count(*) FILTER (WHERE has_table_privilege('joga_app', oid, 'UPDATE')) AS com_update,
       count(*) FILTER (WHERE has_table_privilege('joga_app', oid, 'DELETE')) AS com_delete,
       count(*) FILTER (WHERE has_table_privilege('joga_app', oid, 'TRUNCATE')) AS com_truncate,
       count(*) FILTER (WHERE has_table_privilege('joga_app', oid, 'REFERENCES')) AS com_references,
       count(*) FILTER (WHERE has_table_privilege('joga_app', oid, 'TRIGGER')) AS com_trigger
  FROM app_tables;

-- 6.5 Controle do Alembic e objeto do PostGIS: esperado false nos dois.
SELECT t.relname,
       has_table_privilege('joga_app', t.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE') AS algum_privilegio
  FROM pg_class t
  JOIN pg_namespace n ON n.oid = t.relnamespace
 WHERE n.nspname = 'public'
   AND t.relname IN ('alembic_version', 'spatial_ref_sys')
 ORDER BY t.relname;

-- 6.6 Sequences do app: esperado USAGE em todas e UPDATE em zero.
WITH app_sequences AS (
    SELECT c.oid, c.relname
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public'
       AND c.relkind = 'S'
       AND pg_get_userbyid(c.relowner) = current_user
       AND NOT EXISTS (
           SELECT 1
             FROM pg_depend d
            WHERE d.classid = 'pg_class'::regclass
              AND d.objid = c.oid
              AND d.deptype = 'e'
       )
)
SELECT count(*) AS sequences_app,
       count(*) FILTER (WHERE has_sequence_privilege('joga_app', oid, 'USAGE')) AS com_usage,
       count(*) FILTER (WHERE has_sequence_privilege('joga_app', oid, 'UPDATE')) AS com_update
  FROM app_sequences;

-- 6.7 Memberships: esperado zero linhas.
SELECT r.rolname AS papel_herdado
  FROM pg_auth_members m
  JOIN pg_roles r ON r.oid = m.roleid
  JOIN pg_roles u ON u.oid = m.member
 WHERE u.rolname = 'joga_app'
 ORDER BY r.rolname;

-- 6.8 Default privileges de joga_app no schema public (do papel atual).
SELECT pg_get_userbyid(d.defaclrole) AS owner,
       CASE d.defaclobjtype
           WHEN 'r' THEN 'TABLES'
           WHEN 'S' THEN 'SEQUENCES'
           WHEN 'f' THEN 'FUNCTIONS'
           ELSE d.defaclobjtype::text
       END AS tipo,
       a.privilege_type
  FROM pg_default_acl d
  CROSS JOIN LATERAL aclexplode(d.defaclacl) AS a
 WHERE d.defaclnamespace = 'public'::regnamespace
   AND d.defaclrole = (SELECT oid FROM pg_roles WHERE rolname = current_user)
   AND a.grantee = 'joga_app'::regrole
 ORDER BY owner, tipo, a.privilege_type;

-- =============================================================================
-- 7. Rollback (comentado; execute so depois de apontar JOGA_DATABASE_URL de
--    volta para o papel owner/migrador e reiniciar o servico, sem sessoes de
--    joga_app ativas). Troque `postgres` pelo owner real, se for outro.
-- =============================================================================
-- BEGIN;
-- ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON TABLES FROM joga_app;
-- ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON SEQUENCES FROM joga_app;
-- ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM joga_app;
-- DROP OWNED BY joga_app;  -- revoga grants (joga_app nao e dono de objetos)
-- DROP ROLE joga_app;
-- COMMIT;
--
-- Observacao: voltar a URL para `postgres` reabre o acesso owner/BYPASSRLS
-- para a aplicacao; use apenas como emergencia ou enquanto o papel e removido.

-- =============================================================================
-- 8. Fase 2 opcional: papel dedicado `joga_migrator` (NAO executado aqui)
-- =============================================================================
-- Hoje o papel de migracao e o owner `postgres`, separado do runtime apenas
-- pelas URLs (`JOGA_MIGRATION_DATABASE_URL` x `JOGA_DATABASE_URL`). Um
-- `joga_migrator` proprio exigiria transferir a propriedade de ~120 tabelas,
-- views, sequences, funcoes E tipos/enums de `public` para ele, ajustar as
-- default privileges desse novo papel (inclusive revogar anon/authenticated) e
-- validar `alembic upgrade head`/`alembic check`. Sem esse trabalho, o papel
-- nao tem poder de DDL e nao serve para migrar. Por isso esta fase fica para
-- uma janela com snapshot/backup recuperavel e dry-run em transacao revertida;
-- o script executavel desta entrega so prepara `joga_app` e as default
-- privileges do owner atual. Esboco:
--   * criar `joga_migrator` LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT
--     NOREPLICATION (owner de tabela ignora RLS sem precisar de BYPASSRLS);
--   * conceder USAGE, CREATE no schema public a `joga_migrator`;
--   * transferir ownership de tabelas, views, sequences, funcoes e tipos do
--     app em `public` para `joga_migrator` (exceto extensoes/alembic_version);
--   * repetir as default privileges deste script FOR ROLE joga_migrator
--     (GRANT para joga_app) e REVOKE ALL de anon/authenticated/PUBLIC;
--   * trocar `JOGA_MIGRATION_DATABASE_URL` para o login de `joga_migrator`.
