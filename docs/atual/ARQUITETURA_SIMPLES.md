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

## Download direto do APK (rotas ocultas)

O `deploy/Caddyfile` encaminha `GET /baixar` e `GET /baixar/*` ao backend (uvicorn) antes do fallback da SPA, sem basic auth do painel. São rotas públicas, ocultas e fora de `/api/v1`, sem link no painel e sem página intermediária:

- `GET /baixar` → APK arm64 (64 bits);
- `GET /baixar/32` → APK armv7 (32 bits).

O backend só aceita URL `https://` absoluta em `JOGA_ANDROID_DOWNLOAD_URL_ARM64` e `JOGA_ANDROID_DOWNLOAD_URL_ARMV7`. Sem URL configurada, responde `204` sem corpo (estado atual do repositório, até o APK 1.0.6 ser configurado); com URL configurada, responde `302` direto ao APK com `Cache-Control: no-store`. Links de compartilhamento podem conter token: ficam somente no ambiente/segredo, nunca no Git. Essas rotas não criam site público nem interface no painel (Q-172, código mergeado).

## Regra do matchmaking e quadras

Para formar um grupo, a API exige jogadores suficientes/próximos para o formato e uma categoria de quadra compatível com todos: somente pública não combina com somente privada; “qualquer” combina com ambas. Em seguida, prioriza a quadra livre no horário/duração exatos mais próxima da média das localizações dos selecionados, tenta a seguinte se necessário e aplica o limite máximo de distância individual: cada jogador precisa estar dentro do próprio raio até a quadra, limitado ao teto de 30 km do servidor (`JOGA_MATCHMAKING_MAX_RADIUS_KM`, padrão 30). Sem combinação, a fila continua buscando; espera longa deve ser comunicada e o jogador pode sair. A escolha é do sistema, sem botão de escolha/troca ou reserva pelo jogador. Código mergeado (Q-154); validação Expo Go pendente. O expediente comercial do local, quando cadastrado, substitui a agenda semanal da quadra para disponibilidade no matchmaking e na exibição; a janela precisa caber no expediente do local e o preço/faixa de quadra particular continuam vindo da agenda/preço do espaço quando existir. Sem expediente, vale a agenda semanal da quadra (Q-177/#412, código implementado; validação Expo Go pendente; ADR 0097).

A Q-183 (#424; origens #416/#369/#392; código implementado; validação Expo Go pendente) mantém a disponibilidade **semanal recorrente** (BL-5, sem data específica) e a expõe na fila: `QueueEntryResponse.availability` devolve, por entrada, as janelas semanais vigentes usadas pelo matchmaking (BL-4), e `GET`/`PUT /api/v1/matchmaking/queue` e `POST /api/v1/matchmaking/queue` retornam esse campo. O raio da região existente pode ser ajustado sem reenviar CEP/localização por `PATCH /api/v1/me/region/radius` (`radius_km`, mesma validação 1..100 do perfil); o teto de 30 km do matchmaking continua sendo aplicado na formação. O app usa o mesmo editor de disponibilidade na tela Disponibilidade e no Passo 3 do wizard, com filtros beta de quadra pública, revisão enxuta e cancelamento de busca específica por `PUT` com as restantes.

Quadra pública é grátis por definição. Explorar serve para descobrir/localizar e consultar horários de funcionamento, não reservar quadra pública. Q-160 (código mergeado; validação Expo Go pendente): cadastro/publicação aceita preço zero; vitrine e detalhe exibem os horários sob um único rótulo “Horário de funcionamento” com o horário efetivo (expediente comercial quando existir, senão a agenda semanal da quadra), sem “Agenda semanal”/duplicação por espaço; a janela de disponibilidade e `next_slots` seguem o expediente comercial quando existir, senão a agenda semanal da quadra (Q-169/#391 e Q-177/#412, código implementado; validação Expo Go pendente; ADR 0097). Após a escolha do matchmaking, o app exibe a quadra no lobby/partida e no histórico/detalhe pelo `CourtInfoCard` (nome, endereço completo, fotos, "Abrir no mapa", data/horário, custo e pública/privada; Q-155, código mergeado; validação Expo Go pendente).

No backend de Explorar (Q-181/#417, código implementado; consumo mobile na #418): `GET /api/v1/discovery/bookable-venues?q=...` busca por nome, cidade ou endereço no servidor, antes da paginação; lista e detalhe calculam `open_now`, `closes_at` e `next_open_at` no fuso da quadra pelo horário efetivo (expediente comercial ou agenda semanal, ADR 0097); `GET /api/v1/discovery/bookable-venues/{id}/availability?from&to` devolve, por espaço e dia, janelas e horários com `price_cents`, `band_code` e `available` (antecedência mínima + bloqueios/holds/reservas), sem depender do `next_slots` cortado em 5. O campo `neighborhood` existe no contrato mas fica nulo enquanto o modelo não guardar bairro separado; o detalhe já expõe endereço e coordenadas arredondadas.

No painel da organização (Q-190/#426, código nesta branch), `backend/app/modules/venues/panel.py` (`venue_today_summary`) reutiliza `effective_weekly_hours` e `open_status_for_week` para anexar a cada estabelecimento em `GET /organizations/{id}/venues`, no detalhe e no retorno de criar/editar: `schedule_source` (`business_hours`, `availability` ou `none`), `effective_hours`, `open_now`, `closes_at`, `next_open_at` e `next_booking_today` (próxima reserva `CONFIRMED` do dia local do estabelecimento, pelo fuso do venue). É a mesma fonte do app e do matchmaking (ADR 0097), sem regra duplicada nem migração. O painel web consome esses campos como estão no servidor: `OverviewPanel` mostra o bloco “Hoje”, agrupa próximas reservas em Hoje/Amanhã/Esta semana e usa o status de hoje em “Estabelecimentos”; `VenuePage` mostra o horário efetivo no cabeçalho e o atalho “Editar expediente” foca o bloco de expediente em “Quadras e agenda”.

No lobby fechado, a votação de categoria/quem decide e a escolha de quadra usam os endpoints de `closed-lobbies` e um único bloco “Quadra do lobby” dentro da tela do lobby; a rota `/lobby-court` fica só para deep link/notificação e renderiza o mesmo bloco (Q-162/#377 e Q-185/#420, código nesta branch; validação Expo Go pendente). O dono abre a votação (10 min, 2+ participantes), o grupo vota categoria e quem decide (sistema ou participantes), qualquer participante apura após a janela; com sistema, só o dono confirma e o servidor escolhe a melhor quadra; com participantes, qualquer participante escolhe uma candidata após confirmação. O backend (BL-7) devolve nas candidatas `photo_url` (primeira foto aprovada da quadra, quando houver) e a janela `starts_at`/`ends_at` do lobby. No beta (BL-6), a cédula mantém as opções particulares visíveis, mas desabilitadas na UI, com um único aviso de que só quadra pública/gratuita pode ser escolhida; o backend mantém a regra de votação. Categoria pública confirma o lobby e cria a partida; categoria privada reserva a quadra e para em “Aguardando rateio” (“O pagamento em grupo ainda não está disponível no app.”), pois pagamento/rateio continuam fora do app.

Presença é única por localização (Q-163/#378, código mergeado; validação Expo Go pendente; ADR 0095): GPS/geofence validado no servidor ou fallback da recepção da quadra (`VENUE`). `POST /api/v1/matches/{id}/check-in` exige corpo `GPS`/`VENUE` e responde `409 coordinates_required` sem localização; o APK 1.0.5 antigo não envia o corpo e precisa do novo APK. Com reserva vinculada, o registro canônico é o da reserva e espelha `MatchParticipant` (`PRESENT` ↔ `checked_in`, `NO_SHOW` ↔ `no_show`); ausência em T-30m aplica no-show/Trust uma única vez, com substituição e sem reembolso (ADR 0039); no lobby fechado a reserva paga não é cancelada por confirmação esquecida; o repasse segue a ADR 0040.

## Onde ficam os dados principais

| Informação | Responsabilidade principal |
|---|---|
| Contas, credenciais, vínculo Google e sessões | Identidade e autenticação (login Google valida ID token no servidor e vincula pelo e-mail verificado) |
| Perfil, esportes, disponibilidade e região | Perfil e descoberta |
| Fila, lobbies, partidas, presença/check-in único e resultados | Matchmaking e partidas |
| Organizações, quadras, espaços e horários | Operação de quadras |
| Reservas, cobranças, saldo/extrato e repasses | Reservas e financeiro |
| Passe, progresso, XP, temporada e cosméticos | Catálogo/temporada |
| Amigos, convites, mensagens e clãs | Social e comunidade |
| Denúncias, medidas e recursos | Moderação e privacidade |

O PostgreSQL é a base de estado persistente; PostGIS atende consultas geográficas. O código de configuração aponta para PostgreSQL. Redis não consta nas dependências travadas do backend; se for desejado descrever Redis como serviço ativo, isso exige confirmação separada.

Lobby fechado: abrir à fila casual (`AUTO`/`APPROVAL`) reserva e consome uma Chave de Lobby; cancelar antes do consumo devolve a chave. Com o Passe de Elite ativo, o benefício `private_lobby` (Q-161/#376, código mergeado; validação Expo Go pendente) dispensa a chave nesses modos; “Só convidados” é grátis para todos. A tela “Criar lobby” (Q-184/#419, código nesta branch; validação Expo Go pendente) usa 3 blocos (O jogo, Quem pode entrar, Resumo), mostra o saldo de chaves uma vez e só cita “usar 1 chave” no CTA quando o modo escolhido realmente consome a chave; após criar, abre o lobby criado.

## Serviços externos

| Serviço | O que o código prevê/usa | O que não foi confirmado |
|---|---|---|
| E-mail | Código para cadastro/recuperação e processo de envio configurável. | Provedor e entrega atual no beta: **DESCONHECIDO**. Configuração de workflow não prova ambiente de produção. |
| Google (login Android) | `POST /api/v1/auth/google` recebe o ID token obtido pelo app via OAuth público (`expo-auth-session`, client IDs Android/Web de build; sem Client Secret no app). O backend valida em memória assinatura RS256 com JWKS do Google (cache com TTL), emissor, audiência (`aud`/`azp`), validade e `email_verified=true`; vincula pelo e-mail normalizado à conta existente ou cria conta verificada quando o cadastro permite, sem senha, e emite a mesma sessão/refresh. O ID token não é persistido nem registrado em log. Q-170/#390 e Q-178/#414, ADR 0096, implementados no código com testes de backend/mobile: o build Android declara `com.jogaapp.mobile` para receber `com.jogaapp.mobile:/oauthredirect` junto do deep link `joga://`; o botão fica oculto no Expo Go; o `assetlinks.json` do painel usa o SHA-256 da chave de assinatura própria. | Projeto Google Cloud e client IDs Android/Web, SHA-1 da chave de assinatura própria, variáveis `JOGA_GOOGLE_*`/`EXPO_PUBLIC_GOOGLE_*`: **configurados fora do repositório em 27/12**. Validação real em build próprio Android: **pendente**. Sem credenciais, flag e botão ficam desligados. Play Store e Apple/iOS depois. |
| Pagamentos | Checkout do Passe de Elite por Pix/cartão; outros pagamentos são bloqueados no app. | Provedor, credenciais e modo do beta: **DESCONHECIDO**. O dono confirma que a compra do Passe funciona no beta. |
| CEP/geocodificação | Há consulta de CEP/geocodificação no backend. | Provedor disponível no ambiente, precisão e cobertura: **DESCONHECIDO**. Mapa/rota de navegação não devem ser prometidos. |
| Push | App registra token Expo e recebe deep links; backend valida/revoga token e o worker dedicado (`workers.notification_dispatch`) envia pelo Expo Push Service (Q-158). A central interna é a fonte de verdade. | Development build (Expo Go não recebe push remoto no Android SDK 53), `EXPO_PUBLIC_EAS_PROJECT_ID`, `google-services.json`/FCM/APNs, credenciais do provedor e entrega real com app fechado: **DESCONHECIDO**. Não comprovado ponta a ponta. |
| Armazenamento de mídia | O código contempla imagens de quadras/avatar e revisão conforme os fluxos correspondentes. | Serviço, bucket e disponibilidade do ambiente: **DESCONHECIDO**. |

## Processos e operação

O `deploy/start.sh` inicia, no mesmo container da API, o ciclo automático (`workers.automatic_cycle`, intervalo padrão de ~5 min, sem promessa de tempo real) e o worker dedicado de avisos (`workers.notification_dispatch`, padrão 5 s). O ciclo executa as rotinas existentes em sequência (reservas, matchmaking, partidas/resultados, MMR, temporada, passe, webhooks, repasses, reativações e analytics), com advisory lock no PostgreSQL e timeout por rotina; falha em uma não derruba a API. O painel web consulta a saúde em `/admin/automation` (`GET /api/v1/admin/automation/health`, somente `platform_admin`) e lidera com o estado do ciclo e a última execução (“Ciclo em dia”, “Atenção: rotina atrasada” ou “Sem execução recente”) antes das tabelas de rotinas/processos.

Execução real no beta, disponibilidade do worker e provedores externos são **DESCONHECIDOS**. O ciclo não substitui os workflows versionados de e-mail/limpeza/keepalive e não há promessa de tempo real nem supervisor próprio se o processo cair. O envio de push pelo worker dedicado só ocorre com provedor/configuração válidos; sem isso, o evento permanece sem entrega externa e a central interna continua sendo a fonte de verdade.

## Operação de desenvolvimento (fora do produto)

A coordenação e o desenvolvimento usam o graphify central (`D:\joga\coord\wt-graphify\graphify-out`) e workers/triagem em worktrees, com regras em `AGENTS.md` e `docs/atual/README.md`. Essas ferramentas são operação local de desenvolvimento e não fazem parte do runtime nem da arquitetura do JOGA; não confundir com `backend/workers/` (ciclo automático e avisos do produto).

## Referências técnicas curtas

Configuração e conexão: `backend/app/core/config.py`; módulos de dados: `backend/app/modules/`; ciclo automático: `backend/workers/automatic_cycle.py`, `backend/app/modules/automation/` e `deploy/start.sh` (ver `docs/ops/PROCESSOS_AUTOMATICOS.md`); avisos: `backend/workers/notification_dispatch.py`; API mobile: `mobile/src/api/`; painel: `web/src/`; scripts: `backend/scripts/`; download oculto: `deploy/Caddyfile` e `backend/app/api/downloads.py` (ver `docs/ops/DEPLOY.md`); agendamentos versionados: `.github/workflows/` e `deploy/start.sh`; Google Auth: `backend/app/api/v1/google_auth.py`, `backend/app/modules/identity/google_tokens.py`, `backend/app/modules/identity/email_accounts.py`, `mobile/src/auth/GoogleSignInButton.tsx`, `mobile/src/auth/config.ts`, `mobile/src/auth/google.ts`, `mobile/src/auth/google.test.mjs`, `mobile/src/api/client.ts`, `mobile/app.json`, `web/public/.well-known/assetlinks.json` e `docs/ADR/0096-login-google-vinculo-email-verificado.md`; documentos legais: `docs/legal/` e `mobile/src/legal/documents.ts`; presença: `backend/app/modules/bookings/presence.py`, `backend/app/modules/matches/service.py`, `backend/app/api/v1/matches.py` (ADR 0095); expediente/horários e Explorar no servidor: `backend/app/modules/venues/business_hours.py`, `backend/app/modules/venues/discovery.py`, `backend/app/modules/venues/panel.py`, `backend/app/api/v1/discovery.py`, `backend/app/api/v1/organizations.py`, `backend/app/modules/matchmaking/service.py`, `backend/tests/test_discovery_schedule.py` e `backend/tests/test_organization_venues_today.py` (Q-169/Q-177/Q-181/Q-190; ADR 0097); painel web (Hoje, expediente e saúde): `web/src/pages/organization/OverviewPanel.tsx`, `web/src/pages/VenuePage.tsx`, `web/src/pages/venue/SpacesPanel.tsx`, `web/src/pages/admin/AdminAutomationHealthPage.tsx`, `web/src/lib/venueToday.ts` e `web/src/lib/automation.ts`; lobby: `mobile/src/screens/lobbyCourt.tsx`, `mobile/src/state/lobbyCourt.ts`; ícones: `mobile/assets/` (7 PNGs otimizados, Q-166/#387; validação visual em aparelho pendente) e `mobile/src/ui/BrandLoader.tsx`.
