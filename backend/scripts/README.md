# Scripts operacionais

## `start_season.py`

Inicia uma temporada nova no formato `T{n}` (`T1`, `T2`, ...) por **virada
forçada/antecipada**, idempotente. Fecha a temporada ativa atual mesmo antes de
`ends_at` com o mesmo fechamento normal (`season.closed`, snapshot de troféus
de clã, reset de OP/MMR), cria/garante a temporada com `starts_at=now` UTC,
`ends_at` no fim do trimestre, `track_version=2`, `SeasonRules(500, 2400, 11)`
e a trilha curta de 11 níveis (cards + insígnia Fundador). Rodar de novo não
duplica temporada, níveis, itens nem eventos; grava `log_job` e auditoria
(`season.start_forced`).

### Como rodar

A partir de `backend/`, com `JOGA_DATABASE_URL` apontando para o banco alvo
(lido do ambiente ou do `.env` pela configuração do backend; nunca coloque a
URL no repositório):

```powershell
cd backend
$env:JOGA_DATABASE_URL="postgresql+psycopg://..."
python -m scripts.start_season --code T1 --force
```

`--force` é obrigatório e confirma o fechamento antecipado da temporada ativa.
Em produção/beta, aplique apenas com autorização e auditoria da coordenação.

## `verify_owner_flows.py`

Verificação **por dentro** dos fluxos do dono: matchmaking, lobby fechado
(`CLOSED`/`AUTO`/`APPROVAL`), chaves de lobby, rateio e consumo de ingressos,
compra bloqueada na beta, insígnias, elos e requisitos (Passe de Elite, CEP,
REDE, cooldown de avatar). Usa os serviços e a API em processo (`TestClient`),
sem subir servidor nem chamar rede externa.

### Pré-requisitos

- Postgres local **dedicado a verificação** (o banco de exemplo é
  `joga_verify`).
- Extensão PostGIS criada no banco: `CREATE EXTENSION IF NOT EXISTS postgis;`
- Migrações aplicadas: `python -m alembic upgrade head`
- Dependências de desenvolvimento instaladas (inclui `Pillow`, usada na imagem
  de avatar).

### Como rodar

```powershell
cd backend
$env:JOGA_DATABASE_URL="postgresql+psycopg://joga:joga@127.0.0.1:5434/joga_verify"
python -m alembic upgrade head
python scripts/verify_owner_flows.py
```

### Guarda de banco

Antes de qualquer conexão, o script lê `JOGA_DATABASE_URL` e **recusa** (exit
sem conectar) qualquer URL cujo nome de banco não termine em `joga_verify`
(`assert_db_name`, chamada em `main()` antes de `create_engine`). Isso impede
que a verificação rode em `joga`, `joga_lobby_test` ou outro banco
compartilhado.

### O que ele altera

Depois da guarda, o script apaga os dados do banco de verificação:
`TRUNCATE ... RESTART IDENTITY CASCADE` em todas as tabelas do schema público
presentes em `Base.metadata`, e então semeia catálogo, temporada, esportes e
usuários de teste. **Não** rode contra banco com dados que importam.

### Saída

Imprime uma linha `[PASS]`/`[FAIL]` por verificação, seguida da matriz final
(`RESULTADO: n/m`) e da lista de falhas. Termina com **exit code 0** se tudo
passar e **1** se qualquer verificação falhar.

O script não depende de arquivos fora do repositório: usa `tempfile` para as
mídias do avatar e remove o diretório ao final.
