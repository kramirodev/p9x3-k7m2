# Arquitetura simples e atual

**Revisado em:** 26/12/2026. Esta é uma visão do código; não comprova hospedagem, configuração ou operação do beta.

## Como as partes conversam

```text
App mobile do jogador ─┐
                      ├── API do JOGA ─── PostgreSQL/PostGIS
Painel web autenticado ┘        │
                                ├── processos/scripts de apoio
                                └── serviços externos configurados
```

O app e o painel usam a API; não acessam o banco diretamente. O backend concentra regras e permissões. Há comunicação em tempo real para alguns eventos; a presença de um recurso no código não prova que esteja ativo em todos os ambientes.

## Regra do matchmaking e quadras

Para formar um grupo, a API deve encontrar jogadores suficientes/próximos para o formato e uma categoria de quadra compatível com todos: somente pública não combina com somente privada; “qualquer” combina com ambas. Em seguida, prioriza a quadra livre no horário/duração exatos mais próxima da média das localizações dos selecionados, tenta a seguinte se necessário e respeita um limite máximo de distância por jogador. Sem combinação, a fila continua buscando; espera longa deve ser comunicada e o jogador pode sair. A escolha é do sistema, sem botão de escolha/troca ou reserva pelo jogador.

Pública é grátis por definição. Explorar serve para descobrir/localizar e consultar horários, não reservar quadra pública. A vitrine ainda precisa exibir os horários e o cadastro/publicação precisa aceitar preço zero. Após o matchmaking escolher, o app ainda precisa exibir quadra, endereço completo, fotos, mapa, horário e custo.

## Onde ficam os dados principais

| Informação | Responsabilidade principal |
|---|---|
| Contas, credenciais e sessões | Identidade e autenticação |
| Perfil, esportes, disponibilidade e região | Perfil e descoberta |
| Fila, lobbies, partidas, check-ins e resultados | Matchmaking e partidas |
| Organizações, quadras, espaços e horários | Operação de quadras |
| Reservas, cobranças, saldo/extrato e repasses | Reservas e financeiro |
| Passe, progresso, XP, temporada e cosméticos | Catálogo/temporada |
| Amigos, convites, mensagens e clãs | Social e comunidade |
| Denúncias, medidas e recursos | Moderação e privacidade |

O PostgreSQL é a base de estado persistente; PostGIS atende consultas geográficas. O código de configuração aponta para PostgreSQL. Redis não consta nas dependências travadas do backend; se for desejado descrever Redis como serviço ativo, isso exige confirmação separada.

## Serviços externos

| Serviço | O que o código prevê/usa | O que não foi confirmado |
|---|---|---|
| E-mail | Código para cadastro/recuperação e processo de envio configurável. | Provedor e entrega atual no beta: **DESCONHECIDO**. Configuração de workflow não prova ambiente de produção. |
| Pagamentos | Checkout do Passe de Elite por Pix/cartão; outros pagamentos são bloqueados no app. | Provedor, credenciais e modo do beta: **DESCONHECIDO**. O dono confirma que a compra do Passe funciona no beta. |
| CEP/geocodificação | Há consulta de CEP/geocodificação no backend. | Provedor disponível no ambiente, precisão e cobertura: **DESCONHECIDO**. Mapa/rota de navegação não devem ser prometidos. |
| Push | App tem suporte a notificações e central interna. | Entrega push confiável com app fechado: **DESCONHECIDO**; não foi comprovada ponta a ponta. |
| Armazenamento de mídia | O código contempla imagens de quadras/avatar e revisão conforme os fluxos correspondentes. | Serviço, bucket e disponibilidade do ambiente: **DESCONHECIDO**. |

## Processos e operação

O `deploy/start.sh` inicia, no mesmo container da API, o ciclo automático
(`workers.automatic_cycle`, intervalo padrão de ~5 min, sem promessa de tempo
real) e o worker dedicado de avisos. O ciclo executa as rotinas existentes em
sequência (reservas, matchmaking, partidas/resultados, MMR, temporada, passe,
webhooks, repasses, reativações e analytics), com advisory lock no PostgreSQL
e timeout por rotina; falha em uma não derruba a API. O painel web consulta a
saúde em `/admin/automation` (`GET /api/v1/admin/automation/health`, somente
`platform_admin`).

Execução real no beta, disponibilidade do worker e provedores externos são
**DESCONHECIDOS**. O ciclo não substitui os workflows versionados de
e-mail/limpeza/keepalive e não há promessa de tempo real nem supervisor próprio
se o processo cair.

## Referências técnicas curtas

Configuração e conexão: `backend/app/core/config.py`; módulos de dados: `backend/app/modules/`; ciclo automático: `backend/workers/automatic_cycle.py`, `backend/app/modules/automation/` e `deploy/start.sh` (ver `docs/ops/PROCESSOS_AUTOMATICOS.md`); API mobile: `mobile/src/api/`; painel: `web/src/`; scripts: `backend/scripts/`; agendamentos versionados: `.github/workflows/` e `deploy/start.sh`.
