# RELATÓRIO DE AUDITORIA JURÍDICA E IMPLEMENTAÇÃO DOCUMENTAL — JOGA

**Data:** 15 de dezembro de 2026
**Escopo:** auditoria documental e de implementação real do JOGA para elaboração e integração de Termos de Uso, Política de Privacidade, Aviso de Privacidade e matriz de tratamento de dados.
**Natureza:** documento técnico-jurídico interno de auditoria. Não substitui parecer jurídico formal nem aprovação de advogado inscrito na OAB; as pendências e os riscos abaixo devem ser validados por profissional habilitado antes da operação em escala ou com dinheiro real.

---

## ESCOPO DE HANDOFF — NÃO REVISAR NEM INCLUIR AGORA

Os temas abaixo **não devem ser revisados, alterados, implementados nem incluídos na entrega atual do organizador**. Eles permanecem apenas registrados como achados e pendências futuras no relatório (seções E.3 a E.6) para decisão posterior do responsável e do jurídico:

- Direitos LGPD, exclusão/anonimização automática de conta, exportação de dados, limpeza manual/agendamento e retenção definitiva.
- Custódia, fiscal, NFS-e, operação em conta CPF, políticas de reembolso de passe/pacote, direito de arrependimento e divergências de cancelamento individual.
- Aceite não persistido no cadastro, publicação/aprovação da versão de Termos no backend e hashes de IP/user-agent do mecanismo existente.

O organizador deve tratar esses pontos como **fora do escopo imediato**: não revisar agora, não incluir nos documentos desta entrega e não propor alterações sobre eles neste momento.

---

## A. Documentação analisada

Foram localizados e lidos (integralmente ou nas seções relevantes, quando o arquivo era extenso) os seguintes documentos do repositório `D:\joga\repo`:

**Documentos principais e de arquitetura**
- `README.md`, `AGENTS.md`, `MIGRACAO.md`
- `docs/README.md`, `docs/product/PRODUCT_CONTEXT.md`, `docs/product/BUSINESS_RULES.md`, `docs/product/ROADMAP.md`, `docs/product/ELOS_E_INSIGNIAS.md`
- `docs/architecture/OVERVIEW.md`, `docs/architecture/DATA_FLOW.md` e o schema as-built extraído dos modelos SQLAlchemy (`Base.metadata`)
- `docs/features/FEATURES_INDEX.md`, `docs/features/financeiro.md`, `docs/features/reservas.md`, `docs/features/resultados-e-rating.md`, `docs/features/matchmaking-e-partidas.md`, `docs/features/notificacoes-e-outbox.md`, `docs/features/perfil-e-temas.md`, `docs/features/temporada-e-passe.md`
- `docs/security/PRIVACY.md`
- `docs/ops/DEPLOY.md`, `render.yaml`, `backend/.env.example`, `backend/requirements.lock`, `mobile/package.json`, `mobile/app.json`

**Documentos jurídicos, decisões e pareceres existentes**
- `docs/legal/PENDENCIAS.md`, `docs/legal/PARECERES.md`
- `docs/archive/JURIDICO_PENDENCIAS.md`, `docs/archive/PRIVACIDADE_CPF_E_RETENCAO.md`
- `docs/_meta/OPEN_QUESTIONS.md`
- `docs/ADR/0024-retencao-provisoria-resultados.md`, `docs/ADR/0027-retencao-provisoria-comunicacao.md`, `docs/ADR/0037-reembolsos-e-conciliacao-beta.md`, `docs/ADR/0039-politica-consolidada-cancelamento-substituicao-ausencia.md`, `docs/ADR/0041-trust-factor-eventos-e-restricao.md`, `docs/ADR/0042-ingresso-joga-e-natureza-da-intermediacao.md`, `docs/ADR/0049-modelo-tributario-da-intermediacao.md` (seções pertinentes, inclusive §8), `docs/ADR/0070-assinatura-com-franquia-mensal-expiravel.md`, `docs/ADR/0073-importacao-temporaria-de-avatar-instagram.md`
- `docs/DECISAO_CATALOGO_MENSAL_E_PASSE_2026-11-28.md` e `founder/facts.md`

**Limitação:** a árvore de trabalho já estava suja antes desta auditoria (237 alterações do proprietário na branch `feat/editorial-mobile-visual`), incluindo documentação e telas em edição. A auditoria considerou o estado efetivamente presente em `D:\joga\repo` na data de execução, sem reverter alterações pré-existentes.

---

## B. Implementação auditada

Foram inspecionados o backend, o aplicativo móvel, o painel web, os modelos de banco, migrações, scripts, configuração e integrações externas. Principais módulos e fluxos verificados:

**Identidade, conta e sessão**
- `backend/app/modules/identity/` (modelos, contas por telefone e e-mail, senhas Argon2id, passkeys, dispositivos, sessões, eventos de segurança, auditoria, limpeza)
- `backend/app/api/v1/auth.py`, `email_auth.py`
- `backend/app/modules/email/` (credenciais, desafios, entregas, templates, provedores Brevo/Resend)
- `backend/app/api/v1/request_context.py` e `core/observability.py` (hashes de IP/UA, logs sem PII)
- Fluxo móvel: `mobile/src/screens/entrance.tsx`, `email.tsx`, `system.tsx`; `mobile/src/auth/config.ts`; `mobile/src/api/client.ts` e `types.ts`

**Perfil, região, localização e descoberta**
- `backend/app/modules/profile/` (perfil, modalidades, disponibilidade, região, CPF, CEP)
- `backend/app/api/v1/profile.py`, `discovery.py`, `geo.py`
- `backend/app/modules/venues/` e `organizations/` (estabelecimentos, espaços, agenda, fotos, CNPJ, chave Pix, membros)
- Uso de `expo-location` em `mobile/src/screens/entrance.tsx`, `core.tsx`, `venues.tsx` (somente primeiro plano; região e check-in)

**Matchmaking, partidas, resultados, rating e comunidade**
- `backend/app/modules/matchmaking/` (fila, política, modelo, script `run_matchmaking.py`)
- `backend/app/modules/matches/`, `results/`, `ratings/` (Glicko-2, Trust Factor, rankings)
- `backend/app/modules/social/`, `chat/`, `clans/` (amizades, bloqueios, convites, chat de lobby e clã, clãs, troféus)
- `backend/app/modules/moderation/` (denúncias, classificador `rules_v1`, ações, recursos, operadores)
- `backend/app/api/v1/matchmaking.py`, `matches.py`, `results.py`, `ratings.py`, `social.py`, `users.py`, `chat.py`, `clans.py`, `moderation.py`, `presence.py`, `substitutions.py`, `progress.py`, `stats.py`
- `backend/app/modules/season/`, `passes/`, `tickets/`, `pricing/`, `visual/`, `fiscal/`, `avatar/`
- `backend/app/modules/avatar/instagram.py` (importação temporária de foto pública do Instagram; flag `off` por padrão)

**Reservas, pagamentos, livro-razão e repasses**
- `backend/app/modules/bookings/` (máquina de estados, holds, timers T1/T2/T3/T4, participantes, pagamentos, substituições, presença, cancelamento, repasses)
- `backend/app/modules/payments/` (adaptador Mercado Pago Orders API/Pix, simulador, webhooks, cobranças, reembolsos, disputas financeiras, conciliação)
- `backend/app/modules/ledger/`, `fiscal/`, `api/v1/bookings.py`, `payments.py`, `tickets.py`, `passes.py`, `payment_views.py`
- `backend/app/modules/legal/` e `api/v1/legal.py` (versões de termos, aceite, hash de conteúdo)
- `backend/scripts/cleanup_*.py`, `backend/scripts/release_payments.py`, `advance_bookings.py`

**Notificações, push, e-mail e infraestrutura**
- `backend/app/modules/notifications/`, `outbox/`, `push/`, `realtime/`, `workers/` e `backend/workers/notification_dispatch.py`
- `backend/app/modules/email/sender.py` (Brevo/Resend), `templates.py`
- `backend/app/modules/push/expo.py` (Expo Push Service), `backend/app/modules/social/models.py` (`device_push_tokens`)
- Configuração em `backend/app/core/config.py`, `.env.example`, `render.yaml`, `Dockerfile`/`deploy` (SEM ler valores de segredos de `.env`)

**Painel web e administração**
- `backend/app/api/v1/admin.py`, `admin_venues.py`, `organizations.py`, `web_auth.py`, `admin_guards.py`
- `web/src/lib/api.ts` e painéis de organização (dados de CNPJ, chave Pix, financeiro, moderação)
- Verificação de que o painel não expõe CPF em claro e usa cookie HttpOnly + CSRF

**Serviços de terceiros efetivamente encontrados no código/configuração**
- Mercado Pago (PSP Pix, quando `JOGA_PSP_PROVIDER=mercadopago`; simulador em local/demo)
- BrasilAPI (consulta de CEP e CNPJ)
- Brevo e Resend (e-mail transacional; `email_provider`)
- Expo Push Service (push; URL padrão `https://exp.host/--/api/v2/push/send`), com entrega via FCM/APNs
- Instagram (requisição HTTP à página pública do próprio perfil, somente modo `scrape` local/demo; sem API oficial)
- Hospedagem/banco de dados configuráveis por ambiente (Render no blueprint de demo; provedor externo de PostgreSQL no deploy) — contratos e região PENDENTES DE CONFIRMAÇÃO
- Não foram encontrados SDKs de analytics, rastreamento publicitário, crash reporting ou cookies de marketing no app móvel.

**Pesquisa legislativa e regulamentar considerada**
- Constituição Federal; Código Civil (Lei 10.406/2002); CDC (Lei 8.078/1990); LGPD (Lei 13.709/2018); Marco Civil da Internet (Lei 12.965/2014); ECA (Lei 8.069/1990); ECA Digital (Lei 15.211/2025, vigência em 17/03/2026, com alterações da Lei 15.352/2026); Decreto 12.880/2026 (regulamentação do ECA Digital); Decreto 7.962/2013; atos e orientações da ANPD, incluindo Resoluções CD/ANPD nº 15/2024 (comunicação de incidentes), nº 18/2024 (encarregado) e nº 19/2024 (transferência internacional), orientações preliminares de março/2026 e Guia Orientativo sobre Mecanismos de Aferição de Idade publicado em 09/12/2026.

---

## C. Documentos produzidos

| Documento | Caminho no repositório | Conteúdo |
|---|---|---|
| Termos de Uso do JOGA | `docs/legal/TERMOS_DE_USO.md` | Documento completo, versão 2026-12-15, com identificação do operador pendente, objeto, definições, conta, funcionamento esportivo, comunidade, quadras/reservas, pagamentos/ingressos/passes, suspensão, limitação de responsabilidade, propriedade intelectual, alterações, legislação e foro |
| Política de Privacidade do JOGA | `docs/legal/POLITICA_DE_PRIVACIDADE.md` | Documento completo, versão 2026-12-15, com controlador/DPO pendentes, categorias de dados, origem, finalidades e bases legais, geolocalização, perfilamento e decisões automatizadas, compartilhamento, transferência internacional, retenção/exclusão, segurança, crianças e adolescentes, direitos dos titulares, alterações e contato |
| Aviso de Privacidade do JOGA | `docs/legal/AVISO_DE_PRIVACIDADE.md` | Resumo em linguagem simples para o primeiro acesso/cadastro, com dados, finalidades, localização, compartilhamento, direitos, menores, contato e remissão à Política completa |
| Matriz de Tratamento de Dados | `docs/legal/MATRIZ_TRATAMENTO_DADOS.md` | Matriz por dado coletado, origem, finalidade, necessidade, base legal, armazenamento, compartilhamento, retenção, exclusão, visibilidade e terceiros |
| Relatório de Auditoria | `docs/legal/RELATORIO_AUDITORIA_JURIDICA.md` | Este relatório |
| Conteúdo jurídico embarcado no app | `mobile/src/legal/documents.ts` | Cópia em texto dos três documentos, versão 2026-12-15, para exibição offline no aplicativo |

**Implementação de interface (somente apresentação jurídica):**
- `mobile/src/screens/entrance.tsx`: tela de boas-vindas passa a abrir os Termos em modo leitura; tela `Terms` passa a exibir os documentos completos embarcados (Termos, Política de Privacidade e Aviso), com versão e vigência, links para cada documento e aviso resumido no primeiro acesso; cadastro por telefone passa a ter duas caixas não pré-marcadas (aceite dos Termos e ciência da Política/Aviso) e links para leitura completa.
- `mobile/src/screens/email.tsx`: cadastro por e-mail passa a exibir o aviso resumido, duas caixas não pré-marcadas (aceite dos Termos e ciência da Política/Aviso) e links para os três documentos.
- `mobile/src/screens/system.tsx`: tela “Termos e privacidade” passa a abrir separadamente Termos, Política de Privacidade e Aviso de Privacidade; itens de cancelamento e ingressos apontam para os Termos; texto de exclusão de conta esclarece que o canal de suporte está em implantação.
- Não foi criado registro persistido de aceite no cadastro: o mecanismo existente (`terms_acceptances` via `/legal/terms/accept`) exige versão previamente aprovada/publicada e grava hashes de IP e user-agent, além de versão, conta e data/hora. Como não existe versão aprovada no repositório/ambiente e a regra desta auditoria veda acrescentar coleta de IP ou dados de dispositivo apenas para esse fim, a limitação foi registrada em vez de alterar o schema/arquitetura ou publicar versão sem aprovação formal.

---

## D. Divergências identificadas

### D.1. Funcionalidades implementadas que não estavam documentadas (ou estavam incompletas)

1. **Módulo jurídico já existente no backend** (`backend/app/modules/legal/`, `api/v1/legal.py`, migrações `i2e3f4a5b6c7` e `r2c3d4e5f6a7`): versões de Termos, estados `draft`/`approved`, aceite com hash de conteúdo, hash HMAC de IP e hash de user-agent, contextos `signup`, `credit_purchase`, `pass_purchase`, `booking_ceiling`. A documentação de features só menciona “Termos e legal — IMPLEMENTED” em uma linha, sem detalhar o mecanismo nem o fato de não haver versão aprovada publicada.
2. **Importação temporária de avatar do Instagram** (`backend/app/modules/avatar/`), com scraping da página pública, flag `JOGA_INSTAGRAM_IMPORT_MODE`, remoção pelo usuário e imagem servida autenticada. A documentação de produto fala em “sem fotos de pessoas”, mas o código permite foto real importada do Instagram no beta (flag padrão `off`; `scrape` só em local/demo).
3. **Chat de clã, denúncia de mensagem com ocultação imediata, pedidos de entrada e convites de clã, troféus e snapshots** (`clans/`), além de chat de lobby e convites de amigos.
4. **Moderação completa** (`moderation/`): categorias, limite de 5 denúncias/dia, bloqueio após 3 denúncias improcedentes em 30 dias, classificador determinístico `rules_v1`, ações WARNING/RESTRICT_RANKED/SUSPEND_TEMP, recurso e operadores. A documentação resumia como “moderação e Trust & Safety — PARTIAL”.
5. **Trust Factor com fórmula e limiares implementados** (`ratings/trust.py`): score inicial 100, no-show −30, cancelamento pós-confirmação −7, pré-pagamento −2, multiplicador de reincidência em 30 dias (até 2,0), recuperação por partida concluída (até 6), restrição de 7/30 dias para 2/3 no-shows ou 3/4 cancelamentos pós-confirmação. A documentação já descrevia parcialmente, mas o código e os limiares exatos precisavam constar dos Termos.
6. **Pagamentos e compras**: cobrança Pix via Mercado Pago Orders API, simulador, ledger em reais, compras de pacotes e passes (`purchase_payments`), reembolsos, estornos, conciliação, disputas financeiras de estabelecimentos, janela de contestação de 72 horas, repasse em `starts_at + 2h`, bloqueio de repasse por chargeback (`FinancialService.block_for_chargeback`). A documentação reconhece o estado parcial, mas a Política e os Termos precisavam refletir os fluxos e os dados efetivamente tratados.
7. **Geolocalização para check-in**: envio de latitude/longitude/precisão, cálculo de distância no servidor (haversine), gravação apenas de status, método, distância em metros, precisão e data/hora; raio padrão de 200 m, precisão máxima de 100 m; região salva com arredondamento para duas casas decimais (`JOGA_LOCATION_ROUND_DECIMALS=2`).
8. **Fiscal/CPF**: CPF cifrado AES-256-GCM, AAD = `user_id`, hash HMAC único, remoção do CPF do perfil preservando snapshot em `fiscal_document_takers`; emissão real de NFS-e não implementada; `record_document_intent` grava `pending_manual`. Havia texto no app dizendo que “a NFS-e de intermediação é emitida pelo JOGA”, o que não corresponde ao backend atual.
9. **E-mail transacional** com Brevo/Resend, logs de entrega sem corpo/endereço completo, cooldown de troca de e-mail de 24 h, limites de tentativas e bounce; **push** com Expo Push Service e tokens de dispositivo; **WebSocket** local para tempo real.
10. **Painel administrativo**: criação/edição de usuários, troca de e-mail, reset de senha, suspensão/reativação, revogação de sessões, auditoria; visualização de e-mail e CPF mascarado; verificação de CNPJ via BrasilAPI; dados de chave Pix mascarados.
11. **Avatar e identidade visual**: catálogo de itens, insígnias, itens de temporada e `user_visual_identity`, além de `user_avatars`.
12. **Temporada, XP, missões, streak, passes e ingressos**: lotes com origem, prioridade de consumo (passe → nível/admin → comprado/refund), ingressos comprados sem expiração, franquia de passe por competência mensal não acumulável, expiração de lotes de passe/nível/admin, `win_streaks`, `season_claims`, troféus.
13. **Fila de substitutos** e confirmação de presença pelo estabelecimento; chamada automática de substituto somente quando o número de ativos está ímpar; vaga paga em no-show sem nova cobrança.
14. **Coleta de e-mail do pagador separada do e-mail de login** (`users.email` via `GET/PUT /me/email`, usado pelo Mercado Pago) e possibilidade de e-mail de login diferente (credencial em `user_emails`).

### D.2. Descrições documentais que não correspondiam ao produto real

1. **Idade e menores**: não há coleta de data de nascimento, cálculo de idade, idade mínima, aferição de idade, consentimento parental ou ferramentas de supervisão parental em nenhum ponto do código móvel ou backend. Os documentos existentes não regulamentavam o tema; a documentação jurídica anterior apenas listava “consentimento de menores e idade mínima” como pendência.
2. **Termos de Uso**: o módulo `legal` contém apenas um placeholder de rascunho (“C1 a C14 pendente de revisão jurídica”) e não há migração/seed que publique uma versão aprovada. O app, antes desta implementação, buscava `/legal/terms/current` e, sem versão aprovada, exibia “Nenhuma versão dos Termos foi publicada ainda” ou realizava a compra sem exigir aceite. Os checkboxes de cadastro em `entrance.tsx` e `email.tsx` eram apenas estado local e não eram enviados ao backend.
3. **Política de Privacidade**: não existia documento nem endpoint/tabela de política de privacidade ou aviso de privacidade; a tela “Termos e privacidade” abria o mesmo conteúdo de termos para todos os itens e dois itens apenas exibiam toast “Conteúdo disponível pelo suporte”.
4. **Fluxo de exclusão de conta**: a tela `LgpdDelete` sugere excluir conta, perfil, identidade, mensagens e preferências, mas não existe endpoint ou rotina de exclusão/anonimização de conta; o botão apenas abre a tela de suporte (que está marcada como “Atendimento em implantação”, sem canal real). O mesmo vale para exportação de dados (`LgpdExport`).
5. **Retenção**: os documentos `ADR 0024` e `ADR 0027` descrevem prazos provisórios e execução manual por CLI sem agendamento; `docs/security/PRIVACY.md` reconhece que direitos do titular, exclusão e retenção definitiva dependem da Fase 19A. O código confirma a ausência de agendamento e a existência de dados sem rotina de expurgo (ex.: mensagens de clã, trust/rating, audit_logs, contas, disputas financeiras). Portanto, não era correto prometer exclusão automática ou prazos definitivos.
6. **NFS-e**: o texto da tela de CPF em `system.tsx` afirma que “a NFS-e de intermediação é emitida pelo JOGA contra o mesmo titular”, mas o backend não emite NFS-e; apenas registra intenção `pending_manual` e `mark_issued`/`mark_failed` não têm chamador. `docs/legal/PARECERES.md` confirma parecer fiscal e jurídico pendentes.
7. **Reembolso e cancelamento**: a ADR 0039 e as telas móveis afirmam que, após confirmação, quem cancela antes do cutoff e fica sem substituto não recebe reembolso; porém `BookingSubstitutionService.cancel_participant` não cria `BookingRefundExclusion` (o comentário no código diz explicitamente para não criar exclusão antes do cutoff) e `refund_cancelled_bookings`/`refund_booking` reembolsam cobranças pagas de todos os participantes não excluídos. Além disso, `_refund_tickets` só devolve ingressos de participantes ativos (o desistente fica inativo), gerando tratamento assimétrico entre Pix e ingressos. Há divergência real entre ADR/tela e código que precisa de correção funcional e decisão jurídica (não alterada nesta auditoria).
8. **Catálogo de passe e ingressos**: `backend/app/modules/passes/plans.py` ainda define 4 planos trimestrais legados (10/20/30/50 ingressos/mês a R$ 3,25), enquanto ADR 0070 e a decisão de 28/11/2026 descrevem outro catálogo (mensal/trimestral/semestral ou planos 20/40/70, com conflitos C1–C4 em `OPEN_QUESTIONS.md`). O código não implementa o catálogo novo; o endpoint de assinatura de passe (`POST /me/pass/subscriptions`) não exige aceite de Termos nem tem `terms_version_id`, diferentemente da compra de ingressos.
9. **Compra de crédito com Termos**: `POST /me/tickets/purchases` exige aceite apenas se existir versão `approved`; sem versão aprovada, a compra mantém o comportamento antigo sem aceite. O teste `test_purchase_without_approved_terms_keeps_current_behavior` confirma essa condição. Além disso, `TermsAcceptance.ip_hash` e `user_agent_hash` já existiam no desenho do módulo jurídico (hash HMAC/SHA-256, nunca IP/UA em claro), campo obrigatório `ip_hash` no serviço.
10. **Pagamento real bloqueado**: embora o Mercado Pago esteja implementado e configurado como PSP obrigatório fora de local, a documentação registra que dinheiro real está bloqueado até pareceres da ADR 0049; `money_mode` default é `simulated`, `ticket_purchase_enabled` default é `false`, e `custody_model=C`/`fiscal_mode=provider` falham no boot. O blueprint `render.yaml` é ambiente de demonstração com PSP simulador. A documentação de produto e as telas misturam fluxos de protótipo/demonstração com fluxos que só serão habilitados em produção.
11. **Importação de avatar do Instagram**: a documentação afirma “sem fotos de pessoas; avatar é ícone de catálogo fechado (ADR 0029)”, mas a ADR 0073 e o código permitem foto real importada do Instagram no beta, com scraping de HTML público (risco de violação dos termos do Instagram, além de dados de terceiros se o usuário informar perfil que não seja o seu).
12. **Geolocalização em “perfil”**: a tela de privacidade tem toggles (“Mostrar região no perfil”, “Quem pode me convidar”, “Quem pode ver meu histórico”) que não estão ligados a endpoints nem a campos de backend; são apenas estado local. A Política de Privacidade não promete esses controles; o relatório registra a limitação.
13. **Docs de features desatualizados**: `docs/features/FEATURES_INDEX.md` e `docs/architecture/OVERVIEW.md` datam de `23a5dcc` e não refletem todas as alterações da árvore suja (ex.: evolução de telas, `substitutions`, `presence`, `payment_views`, novos campos). O código foi tratado como fonte de verdade, conforme `AGENTS.md`.
14. **Admin e CPF**: a documentação de privacidade afirma que “nenhum endpoint de painel lê ou decifra CPF” — confirmado: o painel vê apenas `cpf_masked`; não há endpoint que decifre CPF. O `admin.py` exibe e-mail e nome de exibição de usuários, o que está refletido na Política.
15. **Algoritmo de rating**: `ELOS_E_INSIGNIAS.md` está como PLANNED_CONFIRMED e propõe nomes Iniciado/Competidor/Campeão/Coroado/Lenda/Em colocação, mas o código e o app ainda usam Bronze/Prata/Ouro/Platina/Diamante/Provisório (`OPEN_QUESTIONS.md` C12). Os Termos descrevem a nomenclatura atual do código.

---

## E. Questões jurídicas pendentes (não resolvíveis apenas por documentação)

Os itens abaixo são problemas reais identificados na implementação/operação que **não foram alterados** (fora do escopo autorizado) e que a redação de documentos não resolve. Dependem de decisão do responsável, implementação técnica, contratação ou parecer jurídico.

### E.1. Crianças e adolescentes — ECA Digital e LGPD art. 14 (risco crítico)
- **Encontrado:** o cadastro não coleta data de nascimento, não estima nem verifica idade, não exige vínculo com responsável para menores de 16 anos, não oferece supervisão parental, controle de tempo, restrição de comunicação por faixa etária ou consentimento parental específico para crianças. O app permite cadastro aberto, chats com desconhecidos, clãs, convites, localização aproximada, encontros presenciais em quadras e pagamentos. O ECA Digital (Lei 15.211/2025, em vigor desde 17/03/2026, regulamentado pelo Decreto 12.880/2026) aplica-se a produtos ou serviços de tecnologia da informação de acesso provável por crianças e adolescentes, especialmente com interação social; a ANPD publicou orientações e Guia de Aferição de Idade (março e dezembro/2026).
- **Obrigação/risco:** LGPD art. 14 (melhor interesse; consentimento específico para crianças; deveres de transparência e proteção); ECA Digital arts. 3, 5–8 (proteção integral, prevenção, privacidade por padrão, gerenciamento de riscos, classificação/avaliação de conteúdo), 10–14 (aferição de idade compatível com risco e minimização), 16–18 (informações a pais e responsáveis, mapeamento de riscos e relatório de impacto, ferramentas de supervisão parental e controle de tempo/comunicação/geolocalização/compras), 24 (conta de menor de 16 vinculada a responsável, para redes sociais), 25–26 (regras específicas e vedação de perfilamento publicitário), 27–30 (remoção/comunicação de conteúdos graves, notificação de violações, retirada e direito de contestação/recurso), 33 (uso abusivo de denúncias); sanções de até 10% do faturamento ou R$ 50 milhões (art. 35). A ANPD prevê fiscalização a partir de 2027, sem excluir denúncias a qualquer tempo.
- **Por que documentação não basta:** cláusulas contratuais não criam aferição de idade, consentimento parental verificável, ferramentas de supervisão, fluxo de notificação/remoção com recurso nem avaliação de impacto. É necessária decisão de produto e implementação técnica (ou restrição efetiva de acesso por idade), além de revisão jurídica especializada. O JOGA também precisa definir qual idade mínima/estratégia de aferição adotará, considerando o Guia da ANPD e o risco do serviço.

### E.2. Ausência de dados empresariais e de canal de atendimento/DPO
- **Encontrado:** não foram localizados razão social, CNPJ, endereço, representante legal, e-mail oficial de atendimento ou encarregado de dados do JOGA. A tela “Ajuda e suporte” está em implantação e o botão “Atendimento em implantação” está desabilitado; não há e-mail de suporte configurado para usuários (o `render.yaml` usa um Gmail pessoal como remetente de e-mail, o que não constitui, por si, canal oficial de atendimento). Os documentos jurídicos trazem “PENDENTE DE DEFINIÇÃO”.
- **Obrigação/risco:** LGPD arts. 37 e 41 e Resolução CD/ANPD nº 18/2024 (indicação e divulgação do encarregado e canal de comunicação); Decreto 7.962/2013 (identificação do fornecedor e atendimento ao consumidor); CDC arts. 30, 31 e 33; Marco Civil art. 10 (guarda e disponibilização de registros mediante ordem, com transparência). A falta de canal de atendimento impede o exercício efetivo de direitos dos titulares (arts. 18–20 LGPD) e o atendimento consumerista.
- **Por que documentação não basta:** empregar dados fictícios seria ilegal e violaria a regra de não inventar informações; é necessário que o responsável informe os dados societários, contrate/defina canal de atendimento e designe formalmente o encarregado, com publicação e fluxo operacional.

### E.3. Aceite dos Termos e Política no cadastro e ausência de versão aprovada/publicada
- **Encontrado:** o backend possui tabelas e endpoints de Termos, mas não há versão `approved` publicada por migração/seed (apenas o placeholder de rascunho); a criação de conta não registrava aceite; a exigência de aceite só existe na compra de pacote de ingressos (`tickets.py`) e somente após publicar versão aprovada. O contexto `pass_purchase` existe no modelo, mas a assinatura de passe não o utiliza. O aceite existente grava `ip_hash` e `user_agent_hash` (além de `terms_hash`), e o modelo usa `legal_review_ref` obrigatório para aprovação. A interface jurídica foi ajustada nesta auditoria para exibir os documentos completos e coletar aceite/ciência não pré-marcados, mas o registro persistido no backend não foi acionado: não há versão aprovada publicada e o endpoint existente grava hashes de IP/UA além dos campos mínimos, de modo que não foi autorizado alterar a arquitetura nem coletar IP/UA adicionais apenas para esse fim.
- **Obrigação/risco:** prova de aceite contratual (CDC art. 30/31; Decreto 7.962/2013; CC arts. 422 e 423) e segurança jurídica sobre a versão aceita; publicação sem aprovação jurídica formal contraria a governança registrada na ADR 0049 §5.6 e o próprio módulo (`TermsNotApproved`). Além disso, a Política de Privacidade não tem versionamento/aceite no backend; a ciência é apenas exibida no app.
- **Por que documentação não basta:** é necessária decisão do responsável e do advogado sobre aprovar/publicar a versão (preenchendo `legal_review_ref`), definir se o aceite de cadastro será registrado apenas com `user_id`, versão e data/hora (exigiria ajuste de schema/serviço para não coletar IP/UA) ou se o mecanismo atual com hashes será mantido, e publicar a versão no ambiente. Sem isso, o registro de aceite fica inoperante no cadastro.

### E.4. Direitos dos titulares, exclusão de conta, portabilidade e retenção definitiva
- **Encontrado:** não há endpoint nem rotina automática de exclusão/anonimização de conta ou exportação de dados; as telas de LGPD apenas encaminham para “suporte” (desabilitado). A limpeza de dados é feita por scripts CLI manuais, sem agendamento comprovado; há tabelas sem rotina de expurgo (clãs, trust/rating, audit_logs, contas, disputas financeiras, webhooks etc.). A política definitiva de retenção, bases legais e exclusão é explicitamente pendente (Fase 19A) em `docs/legal/PENDENCIAS.md` e `docs/security/PRIVACY.md`.
- **Obrigação/risco:** LGPD arts. 15–16 (término do tratamento e eliminação), 18 (direitos, inclusive portabilidade e eliminação), 19 (prazos de resposta), 20 (revisão de decisões automatizadas), 37 (registro das operações de tratamento); dados financeiros/fiscais devem ser conservados pelos prazos legais aplicáveis, mas os demais não podem ficar indefinidamente sem base. A ausência de processo de atendimento vulnera direitos e dificulta a defesa em fiscalização/incidente.
- **Por que documentação não basta:** a Política não pode prometer exclusão imediata nem exportação que não existem; é necessário implementar fluxo de atendimento autenticado, definir prazos definitivos com advogado/contador, criar rotinas de expurgo/anonimização e designar responsáveis.

### E.5. Custódia, intermediação financeira, PSP e tributação (risco regulatório/fiscal)
- **Encontrado:** o modelo atual usa cobrança Pix via Mercado Pago (quando `psp=mercadopago`), simulador em local/demo, ledger interno de dupla entrada, repasse ao estabelecimento via registro/liquidação posterior (sem split/recebedor automático), custódia modelo B (valores centralizados na conta do JOGA; C não implementada e falha no boot), NFS-e não operacional (`fiscal_mode=disabled`/placeholder), `fee` configurável (padrão 20% + mínimo R$ 8), e a documentação registra que o beta real começa com conta CPF do Mercado Pago e migração para MEI/PJ pendente. Os pareceres fiscal e jurídico da ADR 0049 estão pendentes (`docs/legal/PARECERES.md`).
- **Obrigação/risco:** risco de exercício irregular de atividade de intermediação financeira/custódia de recursos de terceiros, mistura de patrimônio pessoal, responsabilidade tributária (ISS/ISSQN, retenções, NFS-e, IBS/CBS), deveres do CDC (informação clara, reembolso, chargeback/MED), regras do PSP e prevenção à lavagem/fraude. A emissão de NFS-e prometida no texto do app não existe no código. A cobrança de taxa e o repasse em conta de pessoa física sem contrato com fornecedor e sem segregação patrimonial aumentam a exposição.
- **Por que documentação não basta:** é necessário parecer jurídico e fiscal, contrato com estabelecimentos, contratação/definição de custódia e PSP adequados, regularização societária (MEI/PJ), emissão fiscal efetiva e conciliação, além de revisão da política de reembolsos/chargeback. Cláusulas nos Termos não suprem ausência de estrutura regulatória.

### E.6. Política de reembolso, cancelamento, no-show e direito de arrependimento (CDC)
- **Encontrado:** (i) não há política definitiva aprovada de reembolso; a de passe/pacote está em conflito registrado (C3/C4) e a de cancelamento após confirmação/no-show é parcialmente implementada, com divergência de código apontada em D.2.7; (ii) não existe fluxo implementado para o direito de arrependimento de 7 dias do CDC art. 49 na compra de ingressos/passe (não há endpoint de solicitação de devolução em dinheiro pelo consumidor; reembolso só ocorre por cancelamento/estorno tratado no fluxo de PSP); (iii) a regra de “sem reembolso após cutoff/no-show” e a retenção total do valor podem ser questionadas como cláusula abusiva ou desproporcional em relação ao CDC (arts. 51, 53 e 54), especialmente em cancelamentos com antecedência e em serviços não prestados; (iv) o passe ativo não é cancelável pelo endpoint (`cancel_subscription` só cancela pendente; `revoke_subscription` só é acionado por estorno do PSP).
- **Obrigação/risco:** CDC arts. 30, 31, 35, 49 (arrependimento de 7 dias em compras fora do estabelecimento, com devolução integral pelo mesmo meio), 51 (cláusulas abusivas), 53, 54; dever de informação clara e prévia; Decreto 7.962/2013. A manutenção de valores sem contraprestação ou sem política clara pode gerar condenação a restituição, multa e nulidade de cláusula.
- **Por que documentação não basta:** os Termos não podem criar direito de arrependimento operacional nem resolver a divergência de código; é preciso decisão jurídica sobre a política (compatível com o CDC), implementação de fluxo de solicitação/estorno e correção da inconsistência entre ADR 0039, telas e `cancel_participant`/`refund_booking`.

### E.7. Retenção indefinida e bases legais documentadas sem RIPD/ROPA
- **Encontrado:** não há Registro das Operações de Tratamento (ROPA) formal, avaliação de legítimo interesse (LIA) documentada, RIPD/DPIA para tratamentos de risco (localização, moderação, dados de menores, decisões automatizadas) nem procedimento formal de resposta a incidentes. A segurança técnica existe (Argon2id, HMAC de tokens, AES-256-GCM no CPF, controle de acesso, rate limits), mas a camada documental de governança está incompleta. Os prazos de retenção são provisórios e manuais.
- **Obrigação/risco:** LGPD arts. 10 (legítimo interesse), 37 (ROPA), 38 (RIPD quando solicitado pela ANPD ou quando o tratamento puder gerar risco), 48 e Resolução CD/ANPD nº 15/2024 (incidentes), art. 41/Res. 18/2024 (DPO). Sem registro e governança, a demonstração de conformidade fica frágil e a empresa fica exposta em fiscalização da ANPD.
- **Por que documentação não basta:** exige processo interno, controles, designação de responsáveis e revisão jurídica de cada base legal e retenção, além de eventual contratação de DPO.

### E.8. Transferência internacional e contratos com operadores
- **Encontrado:** integrações com Brevo/Resend (e-mail), Expo Push (e FCM/APNs), hospedagem em nuvem e Mercado Pago; não foi localizada a formalização de contratos de operador/DPA, nem a identificação dos países de processamento e da salvaguarda de transferência internacional; o `render.yaml` é ambiente de demonstração e o banco de produção é externo (não confirmado). O `render.yaml` usa remetente Gmail pessoal em vez de domínio próprio verificado.
- **Obrigação/risco:** LGPD arts. 33–36 e Resolução CD/ANPD nº 19/2024; art. 39 (operadores devem seguir instruções e demonstrar conformidade); art. 37 (registro de operadores). A ausência de cláusulas/paises/adequação pode tornar irregular a transferência internacional e dificultar a responsabilização de operadores.
- **Por que documentação não basta:** requer contratação e revisão de contratos, mapeamento de data centers/subprocessadores e eventual cláusula contratual padrão; não pode ser suprido por declaração unilateral na Política.

### E.9. Moderação, notificação de violações e remoção de conteúdo (ECA Digital/Marco Civil)
- **Encontrado:** a moderação cobre denúncias de jogador em lobbies e de mensagens de clã, com decisão humana e recurso; porém não há canal específico e acessível para notificação de violações a direitos de crianças e adolescentes com procedimento de retirada, notificação ao autor, prazo de recurso e resposta (ECA Digital arts. 28–30, 33), nem fluxo de comunicação às autoridades competentes (art. 27; Decreto 12.880/2026 – Centro Nacional de Triagem de Notificações), nem prazos procedimentais formalizados. O classificador é apenas de priorização, não de conteúdo. A tela de suporte está desabilitada.
- **Obrigação/risco:** deveres de prevenção e resposta do ECA Digital, Marco Civil arts. 19 e 21 (responsabilidade e remoção mediante ordem/notificação), LGPD e proteção de menores. A ausência de canal/procedimento é vulnerabilidade regulatória e de reputação.
- **Por que documentação não basta:** exige implementação de canal, procedimento documentado, prazos, equipe responsável e integração com autoridades; não é possível apenas declarar nos Termos.

### E.10. Scraping do Instagram para avatar
- **Encontrado:** `backend/app/modules/avatar/instagram.py` busca HTML público do Instagram sem API oficial, com flag `scrape` permitida em local/demo; o código reconhece risco de violação dos Termos do Instagram e a ADR 0073 afirma que o caminho será apagado antes da produção pública.
- **Obrigação/risco:** possível violação dos termos de uso da Meta, direitos de imagem/autoria de terceiros se o URL informado não for do próprio usuário, e necessidade de base legal/consentimento específico; a operação em demo com dados reais já aciona risco reputacional/contratual.
- **Por que documentação não basta:** a Política descreve o fluxo e a base de consentimento, mas a continuidade do scraping depende de decisão de produto (desligar/substituir por API oficial) e de avaliação jurídica de propriedade intelectual/termos de terceiros.

### E.11. Falta de verificação de idade afeta também pagamentos, chat e encontros presenciais
- **Encontrado:** o app permite que menores de 18 anos realizem pagamentos (quando habilitados), participem de chats com adultos e compareçam a quadras com desconhecidos, sem restrição de faixa etária ou alerta específico.
- **Obrigação/risco:** além do ECA Digital, o CDC e o ECA impõem cuidado e informação adequada; risco de responsabilidade civil por danos a menores e de sanções administrativas. A limitação de responsabilidade nos Termos não afasta deveres legais de proteção.
- **Por que documentação não basta:** exige mecanismo de aferição/restrições e políticas operacionais de segurança; a cláusula de que “pais devem supervisionar” não é suficiente.

---

## F. Informações empresariais pendentes

| Informação | Situação | Onde faz falta |
|---|---|---|
| Razão social / nome empresarial | PENDENTE DE DEFINIÇÃO (não encontrado em docs/founder/código) | Termos de Uso, Política de Privacidade, Aviso, rodapé de e-mails |
| CNPJ / registro empresarial (MEI ou PJ) | PENDENTE DE DEFINIÇÃO; docs indicam operação inicial em conta CPF e migração para MEI/PJ sem data | Identificação do fornecedor (CDC/Decreto 7.962/2013), notas fiscais, contratos |
| Endereço físico | PENDENTE DE DEFINIÇÃO | Identificação do fornecedor, Política, foro/notificações |
| Representante legal / responsável | PENDENTE DE DEFINIÇÃO | Contratos, termos, representação perante ANPD |
| E-mail oficial de atendimento ao usuário | PENDENTE DE DEFINIÇÃO (não localizado canal operacional; `render.yaml` usa e-mail pessoal como remetente) | Termos, Política, Aviso, Decreto 7.962/2013, LGPD |
| Encarregado de dados (DPO): nome e canal | PENDENTE DE DEFINIÇÃO (não existe designação formal) | LGPD art. 41 e Resolução CD/ANPD 18/2024; Política e Aviso |
| Canal/procedimento de atendimento e prazos de resposta | PENDENTE DE DEFINIÇÃO; tela de suporte “em implantação” | Direitos dos titulares, suporte, defesa do consumidor |
| Provedor de hospedagem/banco de dados de produção e região dos dados | PENDENTE DE CONFIRMAÇÃO (render.yaml é demo; banco externo configurável) | Política (operadores e transferência internacional), segurança |
| Contratos com operadores/PSP (Mercado Pago, Brevo/Resend, Expo, BrasilAPI, hospedagem) e países de processamento | PENDENTES DE CONFIRMAÇÃO/FORMALIZAÇÃO | Política, LGPD arts. 33–39 |
| Domínio e remetente oficiais de e-mail | PENDENTE DE DEFINIÇÃO (exemplo atual é conta Gmail em `render.yaml`) | Segurança/e-mail transacional, confiança do usuário |
| Modelo de custódia e segregação (B ou C), conta/PSP definitivo, política de MED/chargeback | PENDENTE DE DEFINIÇÃO (C não implementada; pareceres e contrato com quadra pendentes) | Termos item 8, Política, contratos e operação financeira |
| Política definitiva de reembolso, passe/pacote e no-show | PENDENTE DE DEFINIÇÃO/APROVAÇÃO (conflitos C3/C4; divergência de código) | Termos, telas, atendimento |
| Catálogo comercial definitivo (planos, preços, durações) | PENDENTE DE FORMALIZAÇÃO (ADR 0076 não escrita; código legado vs. decisão de 28/11) | Termos, checkout, Política |
| Idade mínima/estratégia de aferição de idade e supervisão parental | PENDENTE DE DEFINIÇÃO E IMPLEMENTAÇÃO | Termos, Política, Aviso, ECA Digital/LGPD |
| Destinação do scraping do Instagram (desligar na produção?) | PENDENTE DE DECISÃO | Política e operação |
| Programa de integridade/segurança, RIPD, ROPA e plano de incidentes | PENDENTES DE FORMALIZAÇÃO | LGPD arts. 37, 38, 48; ANPD |

---

## G. Verificação final

**Arquivos efetivamente criados ou alterados nesta auditoria**
- Criados:
  - `docs/legal/TERMOS_DE_USO.md`
  - `docs/legal/POLITICA_DE_PRIVACIDADE.md`
  - `docs/legal/AVISO_DE_PRIVACIDADE.md`
  - `docs/legal/MATRIZ_TRATAMENTO_DADOS.md`
  - `docs/legal/RELATORIO_AUDITORIA_JURIDICA.md`
  - `mobile/src/legal/documents.ts`
- Alterados:
  - `mobile/src/screens/entrance.tsx`
  - `mobile/src/screens/email.tsx`
  - `mobile/src/screens/system.tsx`

**O que foi alterado na interface:** exclusivamente a apresentação dos documentos jurídicos e dos avisos correspondentes (tela inicial, cadastro por e-mail/telefone, tela “Antes de começar” e tela “Termos e privacidade”). Não foram alteradas regras de negócio, matchmaking, rating, Trust Factor, pagamentos, reservas, geolocalização, permissões, coleta de dados, APIs, banco de dados, SDKs, dependências, telas não relacionadas ou identidade visual. Nenhum backend/migração foi modificado. O registro persistido do aceite no cadastro não foi implementado nesta auditoria porque o mecanismo existente exige versão aprovada (inexistente) e armazena hashes de IP/UA além dos campos mínimos permitidos; a limitação está declarada na seção E.3.

**Verificação técnica executada**
- `tsc --noEmit` do projeto `mobile`: **passou sem erros** após as alterações.
- Prettier aplicado nos arquivos móveis alterados: **ok**.
- Revisão de correspondência entre a documentação produzida e o código: conferidos dados coletados, campos de banco, endpoints, integrações, terceiros, localização, modalidades, pagamentos, retenção, moderação, menores e decisões automatizadas. As pendências e divergências que não podiam ser resolvidas por documento foram registradas nas seções D, E e F, sem tentativa de alterar funcionalidades ou maquiar a operação real.

**Limitações declaradas**
- Os documentos foram elaborados com base no código e nas configurações encontradas; não substituem parecer jurídico formal nem revisão por advogado. As informações societárias, de DPO, atendimento, contratos e políticas pendentes constam como PENDENTES DE DEFINIÇÃO nos próprios documentos, conforme a regra de não inventar dados.
- Não foi possível validar a execução visual do aplicativo em dispositivo ou emulador nesta auditoria; a verificação de interface foi estática (código e typecheck). O registro persistido de aceite no cadastro não foi implementado (seção E.3); o mecanismo existente de aceite permanece condicionado à publicação de uma versão aprovada e à decisão sobre os campos de prova.
