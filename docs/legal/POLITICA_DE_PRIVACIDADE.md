# POLÍTICA DE PRIVACIDADE DO JOGA

**Versão:** 2026-12-26
**Data de vigência:** 26 de dezembro de 2026

> **INFORMAÇÕES DO CONTROLADOR E DO ENCARREGADO**
>
> Controlador: Kauã Ramiro Oliveira, pessoa física, CPF 218.383.527-32, com endereço em numero 347, casa 101, Rio de Janeiro/RJ, CEP 20740-260, e-mail kramirodev@gmail.com.
> Encarregado pelo tratamento de dados pessoais (DPO): PENDENTE DE DEFINIÇÃO (nome e canal de contato).
> Canal de atendimento ao titular: kramirodev@gmail.com (o aplicativo mantém a tela de ajuda em implantação e não disponibiliza atendimento humano em tempo real nesta versão).

## 1. QUEM SOMOS E O QUE É ESTA POLÍTICA

1.1. Esta Política de Privacidade explica como o JOGA coleta, utiliza, armazena, compartilha, conserva e elimina dados pessoais no aplicativo móvel JOGA, no backend, no painel administrativo interno e nos serviços relacionados, em conformidade com a Lei 13.709/2018 (LGPD), o Marco Civil da Internet (Lei 12.965/2014), o Código de Defesa do Consumidor, o Estatuto da Criança e do Adolescente (Lei 8.069/1990), a Lei 15.211/2025 (ECA Digital), o Decreto 12.880/2026 e a regulamentação da Autoridade Nacional de Proteção de Dados (ANPD).

1.2. Esta Política é independente dos Termos de Uso. O aceite dos Termos de Uso não constitui consentimento genérico para todos os tratamentos de dados. Cada tratamento é fundamentado na base legal indicada nesta Política, conforme a LGPD.

1.3. O JOGA atua como controlador dos dados pessoais tratados na operação da Plataforma, salvo quando atuar como operador de dados de uma organização ou quando o parceiro atuar como controlador independente (por exemplo, instituição de pagamento ou estabelecimento na prestação do serviço). Os dados de estabelecimentos e de seus representantes também são tratados para viabilizar o cadastro, a verificação de CNPJ, a agenda, os repasses e a relação comercial.

## 2. DADOS PESSOAIS COLETADOS E ORIGEM

2.1. **Cadastro, autenticação e conta.**
- E-mail de login, verificado por código de 6 dígitos, e senha armazenada apenas como hash Argon2id.
- Login com Google (Android): ID token emitido pelo Google, recebido pelo aplicativo e enviado ao backend, onde é validado em memória (assinatura RS256, emissor, audiência, validade e e-mail verificado). O e-mail verificado é usado para entrar na conta existente ou criar uma nova conta verificada; o nome do perfil Google pode preencher o nome de exibição inicial. O ID token não é armazenado nem registrado em logs e o JOGA não acessa outros dados da conta Google.
- Credenciais de passkey: identificador público da credencial, chave pública, contador de uso, transportes e nome do dispositivo; nunca a chave privada.
- Telefone, quando a autenticação por telefone estiver habilitada: o número é usado para envio de código e armazenado apenas como hash HMAC para busca e vinculação, com data de verificação; o número em claro não fica no banco de dados do JOGA.
- Identificador interno da conta (UUID), tag pública (formato `#` + caracteres derivados do UUID), status da conta, datas de criação e atualização, motivo e prazo de suspensão.
- Nome de exibição, biografia, preferências visuais (ícone, moldura, cor de destaque, entrada, emote e insígnia equipada), catálogo de itens desbloqueados e insígnias.
- Avatar: ícone de catálogo fechado ou, quando a funcionalidade de importação estiver habilitada, a URL da página pública do Instagram informada pelo próprio usuário, o nome de usuário derivado dela e a imagem processada em JPEG 512×512 sem EXIF, guardada em armazenamento privado. A URL assinada da CDN não é persistida.
- Dados de sessão e segurança: hashes HMAC dos tokens de acesso e renovação, datas de expiração, família de sessão, revogação e motivo, dispositivo (plataforma Android/iOS/web, nome informado, último acesso), desafios de verificação de telefone/e-mail/passkey (hash do código, tentativas, prazo, hash do IP), eventos de segurança (tipo, hash do IP, metadados sem PII) e registros de auditoria de ações administrativas e sensíveis (autor, ação, recurso, motivo e detalhes).
- Token de notificação push e plataforma do dispositivo, quando o usuário registra o token.

2.2. **Perfil esportivo, região e matchmaking.**
- Modalidades e formatos esportivos, nível autodeclarado (iniciante, intermediário ou avançado), preferência de quadra (pública, privada ou qualquer), janelas semanais de disponibilidade e fuso horário.
- Região de busca: origem (GPS ou CEP), CEP, cidade, estado, raio de busca (km), coordenadas do centro aproximada com arredondamento para duas casas decimais e data de atualização. No GPS, a coordenada capturada é arredondada antes de ser gravada; no CEP, o centro é obtido por consulta a serviço de CEP.
- Fila e lobbies: formato, modo (casual ou ranqueado), preferência de quadra, nível usado na entrada, status, coordenadas aproximadas da região e raio, datas de entrada/pareamento/expiração, equipe, participantes, substitutos em espera e histórico de chamadas e confirmações.
- Resultados, rating e estatísticas: relatos de resultado, confirmações de capitão, rodadas, votos, análises internas, disputas, evidência textual, decisões, revisões, rating interno (MMR), desvio, volatilidade, partidas jogadas, divisão, colocação, histórico de eventos de rating, estatísticas de partidas, vitórias, derrotas, empates, presença, sequências, XP, nível de temporada, missões, insígnias, itens e troféus de clã.
- Trust Factor: pontuação interna, eventos (tipo, gravidade, detalhes como delta e score antes/depois, vínculo com partida/reserva), datas e restrição temporária da fila ranqueada.

2.3. **Localização do aparelho e presença.**
- Localização aproximada para região: o app solicita permissão de localização em primeiro plano quando o usuário aciona a função de usar a localização do aparelho. A coordenada obtida é enviada ao backend, arredondada para duas casas decimais (precisão aproximada de cerca de 1 km) e armazenada como centro de busca.
- Localização para confirmação de presença (check-in): quando o usuário escolhe confirmar presença por GPS, o app envia latitude, longitude e precisão em metros ao backend, na janela definida para a reserva. O backend calcula a distância até as coordenadas do estabelecimento e grava apenas o resultado (status PRESENT, UNVERIFIED ou NO_SHOW, método, distância em metros, precisão em metros e data/hora da confirmação). As coordenadas brutas do jogador não são gravadas de forma permanente no banco de dados nem exibidas a outros usuários.
- Não há rastreamento contínuo em segundo plano nem coleta de localização fora das ações descritas. O usuário pode recusar a permissão de localização e usar CEP para a região ou a confirmação presencial pelo estabelecimento, quando aplicável.

2.4. **Comunicação, comunidade e conteúdo.**
- Mensagens de chat de lobby e de clã, com remetente, texto, data/hora e, no caso de clã, marca de ocultação e revisor.
- Pedidos de amizade, amizades, bloqueios, convites de lobby e de clã, pedidos de entrada em clã, papéis e histórico de membros, nomes, tags e descrições de clãs, troféus e snapshots de temporada.
- Denúncias de jogadores e de mensagens: denunciante, denunciado, lobby ou clã, categoria, descrição, até cinco mensagens de contexto selecionadas, metadados do classificador, prioridade, severidade, status, revisão, decisão, operador responsável, motivo e recurso.
- Evidências textuais de disputa de resultado, com até 2.000 caracteres, vinculadas à disputa e ao participante.
- Denúncias de mensagens de clã: mensagem, denunciante, motivo, status, revisor, nota de decisão e datas.

2.5. **Pagamentos, reservas e dados fiscais.**
- Reservas: lobby, organização, espaço, horário, status, preço do espaço, taxa de intermediação, total, política de cancelamento, temporizadores, participantes, vagas, contribuição, forma de quitação, consumo de ingressos, presença, substituições, eventos e motivos de cancelamento.
- Pagamentos: identificadores de cobrança, ordem e pagamento no provedor, valor, status, detalhes do provedor, e-mail do pagador, código Pix (QR Code e versão em base64), link do comprovante, datas de criação, expiração, sincronização e pagamento, e-mails e eventos de webhook, payload bruto de webhook do PSP, hash do payload, tentativas e erros.
- Reembolsos e contestações: valores, tipo, status, motivo, solicitante, referência do provedor, datas, disputas financeiras de estabelecimentos, evidências, decisões e histórico de liberação de valores ao estabelecimento.
- Fiscal: CPF do jogador tomador (armazenado cifrado com AES-256-GCM, com identificador de chave, hash HMAC para unicidade e dois últimos dígitos para exibição), snapshots de CPF em documentos fiscais, CNPJ do estabelecimento, razão social, endereço, dados públicos de consulta de CNPJ, documento legal do responsável, tipo e chave Pix (este último exibido mascarado no painel).
- Estabelecimentos e organizações: nome, CNPJ, status de verificação, snapshot da consulta de CNPJ, documento legal, tipo e chave Pix, status de repasse, endereço, coordenadas, fotos de quadra, horários, bloqueios e membros da organização com papel e vínculo.

2.6. **Dados técnicos, logs e segurança.**
- Registros de acesso e erro do servidor: método HTTP, caminho, status, duração, identificador de requisição e data/hora, sem corpo de requisição e sem PII em claro nos logs da aplicação.
- Hashes HMAC de IP e hash de user-agent em desafios, eventos de segurança, limites de tentativas e aceite de termos; o IP em claro não é armazenado pelo backend do JOGA. Provedores de infraestrutura, hospedagem, segurança ou e-mail podem registrar endereços IP em seus próprios logs de conexão, conforme a configuração e a política desses provedores.
- Contadores de limite de tentativas por e-mail (hash), IP (hash) e usuário; registros de entrega de e-mail (tipo, status, provedor, identificador da mensagem, hash do e-mail, referência, tentativas e código de erro, sem corpo ou código); eventos de outbox; notificações e seu conteúdo operacional; logs de auditoria.
- Tokens e credenciais são armazenados no dispositivo em armazenamento seguro (Keychain/Keystore) e nunca em texto claro no banco.

2.7. **Origem dos dados.** Os dados podem vir de: (i) fornecimento direto pelo usuário; (ii) geração automática pelo uso do aplicativo; (iii) outros usuários, como convites, amizades, mensagens, denúncias, resultados e avaliações; (iv) estabelecimentos e organizações; (v) terceiros integrados, como Mercado Pago (status de pagamento), provedor de e-mail (entrega), Expo Push (tickets de entrega), BrasilAPI (consulta de CEP e CNPJ) e, quando o usuário solicita a importação de avatar, a página pública do Instagram; e, no login com Google, o ID token emitido pelo Google Identity Services.

## 3. FINALIDADES E BASES LEGAIS

3.1. O JOGA não utiliza consentimento como justificativa genérica. As bases legais são avaliadas por finalidade, nos termos do artigo 7º da LGPD (e, quando houver dado pessoal sensível, do artigo 11):

| Finalidade | Dados envolvidos | Base legal principal |
|---|---|---|
| Criar e manter conta, autenticar, emitir e revogar sessões, recuperar acesso e prestar suporte | E-mail, senha (hash), passkey, telefone (hash), tag, perfil, dispositivos, sessões | Execução de contrato e procedimentos preliminares (art. 7º, V) |
| Segurança da conta, prevenção a fraude, abuso e acessos indevidos, limitação de tentativas e auditoria | Hashes de IP/user-agent, eventos de segurança, sessões, dispositivos, contadores de tentativas, logs de auditoria | Legítimo interesse (art. 7º, IX) e execução de contrato (art. 7º, V); cumprimento de obrigação legal quando aplicável |
| Operar perfil esportivo, filas, matchmaking, lobbies, partidas, resultados, disputas, rating, rankings, Trust Factor, temporada, clãs e estatísticas | Modalidades, nível, disponibilidade, região aproximada, fila, lobby, partidas, resultados, evidências, rating, Trust Factor, clãs e mensagens | Execução de contrato (art. 7º, V); legítimo interesse para segurança e integridade competitiva (art. 7º, IX) |
| Definir região de busca e confirmar presença em reservas | Localização em primeiro plano, coordenadas arredondadas, CEP, distância, precisão, método e data/hora | Consentimento para a permissão de localização do aparelho (art. 7º, I), quando aplicável, e execução de contrato (art. 7º, V); legítimo interesse na prevenção de no-show e fraude (art. 7º, IX) |
| Processar reservas, pagamentos, ingressos, passes, reembolsos, estornos, repasses e conciliação | Dados da reserva, valores, pagador, e-mail, dados do PSP, reembolsos, disputas financeiras | Execução de contrato (art. 7º, V); cumprimento de obrigação legal ou regulatória (art. 7º, II) quando aplicável; legítimo interesse na prevenção a fraude (art. 7º, IX); exercício regular de direitos (art. 7º, VI) em contestações |
| Cumprir obrigações fiscais e registrar documentos fiscais e snapshots de CPF | CPF, nome, valores, CNPJ, dados da reserva | Cumprimento de obrigação legal ou regulatória (art. 7º, II) e execução de contrato (art. 7º, V), conforme a obrigação aplicável |
| Moderar conteúdo, apurar denúncias, aplicar medidas, processar recursos e manter a segurança da comunidade | Denúncias, descrições, mensagens de contexto, classificador, decisões, recursos e registros de auditoria | Legítimo interesse (art. 7º, IX); execução de contrato (art. 7º, V); cumprimento de obrigação legal, inclusive proteção de crianças e adolescentes (art. 7º, II) |
| Enviar notificações operacionais no aplicativo, push e e-mail transacional (prazos, partidas, pagamentos, segurança) | E-mail, token de push, notificações e dados operacionais | Execução de contrato (art. 7º, V) e legítimo interesse (art. 7º, IX); consentimento para a permissão de notificações no sistema operacional, quando exigido |
| Importar foto pública do próprio perfil do Instagram, quando a funcionalidade estiver habilitada | URL pública, nome de usuário, imagem | Consentimento (art. 7º, I), manifestado pela ação de importar, podendo ser revogado com a exclusão do avatar |
| Prevenir e tratar incidentes de segurança e atender autoridades | Registros de segurança, logs de auditoria, dados afetados | Cumprimento de obrigação legal ou regulatória (art. 7º, II) e legítimo interesse (art. 7º, IX) |
| Exercer direitos em processos administrativos, judiciais ou arbitrais | Registros necessários à defesa, aceites, pagamentos, comunicações | Exercício regular de direitos (art. 7º, VI) e cumprimento de obrigação legal (art. 7º, II) |

3.2. O consentimento, quando utilizado, é específico, informado, livre e destacado, e pode ser revogado a qualquer momento pelos meios indicados nesta Política, sem prejuízo da validade dos tratamentos já realizados com base em outra hipótese legal.

3.3. O legítimo interesse é utilizado apenas quando há interesse legítimo do JOGA ou de terceiros, necessidade do tratamento e expectativa razoável do titular, sem prevalência de direitos fundamentais. O JOGA não utiliza dados pessoais para publicidade comportamental nem vende dados pessoais.

## 4. DADOS OBRIGATÓRIOS E OPCIONAIS

4.1. São obrigatórios para criar e manter a conta os dados necessários à autenticação e identificação mínima (e-mail ou telefone, conforme o método disponível, senha ou passkey, nome de exibição, tag e aceite dos Termos). O não fornecimento desses dados impede a criação da conta.

4.2. São opcionais, conforme a funcionalidade: biografia, avatar importado do Instagram, modalidades e nível, disponibilidade, região por GPS ou CEP, CPF, dados de pagamento, clã, amigos, mensagens, avaliações e notificações push. A recusa de dados opcionais pode impossibilitar apenas a funcionalidade correspondente (por exemplo, sem região não é possível entrar na fila; sem CPF o documento fiscal do espaço pode ficar pendente; sem localização autorizada pode-se usar CEP ou confirmação presencial).

4.3. O usuário não deve inserir em campos livres (biografia, chat, clã, denúncia, evidência) dados sensíveis próprios ou de terceiros sem necessidade, como informações de saúde, biometria, religião, política, vida sexual ou dados de crianças que não sejam estritamente necessários à finalidade da funcionalidade. O JOGA não solicita dados sensíveis para cadastro ou matchmaking.

## 5. GEOLOCALIZAÇÃO

5.1. O JOGA utiliza localização apenas em primeiro plano e mediante permissão do sistema operacional:
- para definir a região de busca, quando o usuário escolhe usar a localização do aparelho; a coordenada é arredondada para duas casas decimais antes de ser armazenada e usada no matchmaking;
- para confirmar presença em uma reserva, quando o usuário escolhe a confirmação por GPS; a coordenada é usada para calcular a distância até o estabelecimento e não é armazenada de forma permanente.

5.2. A localização aproximada do jogador não é exibida a outros usuários como endereço ou coordenada. O lobby utiliza coordenadas do centro aproximado para calcular distância e escolher quadras; os endpoints de consulta de lobby não expõem a coordenada do jogador. As coordenadas e o endereço do estabelecimento são exibidos a usuários autenticados na descoberta e na reserva, pois constituem informação pública do local.

5.3. Não há rastreamento em segundo plano, histórico contínuo de deslocamentos nem compartilhamento de localização precisa com outros jogadores. O JOGA pode compartilhar com o estabelecimento a informação de que o jogador confirmou presença e o status de presença, conforme a reserva.

## 6. DADOS ESPORTIVOS, PERFILAMENTO E DECISÕES AUTOMATIZADAS

6.1. O JOGA realiza tratamentos automatizados para:
- **Matchmaking e formação de equipes:** seleção por região aproximada, disponibilidade, formato, modo, nível (casual) e rating/MMR (ranqueado), com balanceamento de equipes por nível ou rating e restrição de fila ranqueada por Trust Factor.
- **Rating e divisão:** cálculo de Glicko-2 por equipe (glicko2_team_v1), atualização de rating e divisão após partidas finalizadas, com histórico imutável e regras para partidas casuais, anuladas e em disputa.
- **Trust Factor:** cálculo de pontuação interna por ausências e cancelamentos, recuperação por partidas concluídas e aplicação de restrição temporária à fila ranqueada (7 ou 30 dias, conforme reincidência em 30 dias).
- **Moderação:** classificação determinística de prioridade e severidade de denúncias (rules_v1) com base em categoria, reincidência, quantidade de mensagens de contexto e tamanho da descrição, sem aplicar penalidade automática; a decisão é humana.
- **Rankings e estatísticas:** ordenação por rating e cálculo de estatísticas, presença, sequências, XP, missões e insígnias.

6.2. Esses tratamentos produzem classificações e inferências sobre desempenho esportivo, confiabilidade e risco de conduta. Eles não são usados para publicidade, perfilamento comercial ou análise emocional. O MMR bruto e o score de Trust Factor não são exibidos ao jogador; as consequências práticas são a divisão/posição, o balanceamento, a restrição temporária da fila ranqueada e as medidas de moderação.

6.3. O titular pode solicitar informações sobre os critérios e a revisão humana de decisões automatizadas que afetem seus interesses, nos termos do artigo 20 da LGPD, pelos canais de atendimento indicados. Atualmente, a contestação de restrição de fila ranqueada e de medidas de moderação depende dos fluxos de recurso disponíveis no aplicativo e do atendimento humano, conforme o canal de suporte estiver disponível.

## 7. COMPARTILHAMENTO DE DADOS

7.1. O JOGA compartilha dados pessoais apenas na medida necessária às finalidades desta Política, com as seguintes categorias de destinatários:

a) **Outros usuários autenticados:** nome de exibição, tag, avatar/identidade visual, nível, equipe, divisão, posição em ranking, partidas jogadas, clã, mensagens enviadas em chats de lobby/clã, status de presença na reserva compartilhada e informações de perfil exibidas nas telas. E-mail, telefone, CPF, endereço, coordenadas do jogador e dados de pagamento não são exibidos a outros jogadores.
b) **Estabelecimentos e organizações:** dados da reserva, identificadores dos participantes, valores, status de pagamento e presença, informações do espaço e do responsável, e dados necessários ao repasse e à emissão fiscal. O painel do estabelecimento não exibe CPF do jogador; o e-mail do pagador é usado pelo PSP e não é exibido no perfil público.
c) **Processadores de pagamento:** Mercado Pago, quando configurado como PSP, recebe dados da cobrança (valor, descrição, referência externa, e-mail do pagador e metadados da reserva ou compra) e devolve status, QR Code e informações de pagamento; o payload de webhooks é armazenado para idempotência e auditoria. O PSP pode atuar como controlador independente em relação aos seus próprios fins e obrigações regulatórias.
d) **Prestadores de infraestrutura e comunicação:** provedor de hospedagem e banco de dados, provedor de e-mail transacional (atualmente Brevo ou Resend, conforme configuração), Expo Push Service e, por meio dele, os serviços de push do sistema operacional (FCM/APNs), armazenamento privado de mídia, serviço de consulta de CEP/CNPJ (BrasilAPI) e, quando o usuário solicita a importação de avatar, a página pública do Instagram.
e) **Autoridades públicas e terceiros legitimados:** mediante obrigação legal, ordem judicial ou administrativa, requisição de autoridade competente, exercício regular de direitos, proteção da segurança de usuários ou de crianças e adolescentes, ou prevenção a fraude.
f) **Em caso de reorganização societária:** em fusão, aquisição, incorporação ou venda de ativos, os dados podem ser transferidos ao sucessor, com manutenção das finalidades e desta Política e comunicação aos titulares quando exigido por lei.

7.2. O JOGA não vende dados pessoais, não compartilha dados para publicidade comportamental e não utiliza SDKs de analytics ou rastreadores de terceiros no aplicativo nesta versão. O painel administrativo web utiliza cookie HttpOnly de sessão e cookie CSRF, estritamente necessários à autenticação interna.

7.3. A lista completa de prestadores, seus papéis (controlador ou operador), países de processamento e contratos de tratamento e transferência está PENDENTE DE CONFIRMAÇÃO CONTRATUAL e será incorporada a esta Política quando definida.

## 8. TRANSFERÊNCIA INTERNACIONAL DE DADOS

8.1. O JOGA utiliza serviços de terceiros que podem processar dados no Brasil ou no exterior, notamment provedores de e-mail, serviço de push (Expo e sistemas operacionais móveis), hospedagem em nuvem e processamento de pagamentos. O fluxo concreto, a localização dos servidores e a empresa contratada dependem da configuração de produção, que está PENDENTE DE CONFIRMAÇÃO.

8.2. Quando houver transferência internacional, o JOGA adotará as salvaguardas exigidas pelos artigos 33 a 36 da LGPD e pela regulamentação da ANPD (inclusive a Resolução CD/ANPD nº 19/2024), como cláusulas contratuais específicas, cláusulas contratuais padrão ou decisão de adequação aplicável, e informará os titulares nos termos exigidos. A avaliação jurídica e os contratos com os prestadores estão pendentes de formalização.

## 9. RETENÇÃO, EXCLUSÃO E ANONIMIZAÇÃO

9.1. Os dados são mantidos pelo tempo necessário às finalidades informadas, ao cumprimento de obrigação legal ou regulatória, ao exercício regular de direitos, à prevenção a fraude e à segurança. A política definitiva de retenção e eliminação está PENDENTE DE APROVAÇÃO JURÍDICA (tratada no plano interno como Fase 19A); os prazos abaixo são os parâmetros técnicos provisórios atualmente configurados nos scripts manuais de limpeza e nos arquivos de configuração:

- desafios de verificação de telefone/e-mail/passkey: 1 dia após a expiração;
- sessões: 30 dias após expiração ou revogação;
- eventos de segurança: 90 dias;
- contadores de limite de tentativas: 24 horas;
- mensagens de chat de lobby: 730 dias;
- convites de lobby respondidos, expirados ou cancelados: 90 dias;
- eventos de outbox despachados ou falhos: 30 dias;
- tokens de push revogados: 90 dias;
- notificações: 180 dias;
- relatos e confirmações de resultado, decisões, revisões e análises de partidas encerradas: 730 dias;
- evidências de disputa encerrada: 365 dias;
- contexto e descrição de denúncias de moderação: 180 dias (redação do texto e limpeza do contexto);
- registros de entrega de e-mail: 90 dias;
- payload de e-mail já despachado: 1 hora;
- cache de CEP: 30 dias.

9.2. Os scripts de limpeza são executados manualmente por linha de comando e não possuem agendamento automático comprovado nesta versão; portanto, os prazos acima não constituem promessa de exclusão automática e imediata. Dados de contas ativas, registros financeiros, fiscais, contábeis, de pagamento, de aceite, de auditoria, de disputas e de prevenção a fraude podem ser conservados por prazo superior ao necessário à prestação do serviço quando houver obrigação legal, regulatória, contratual ou exercício regular de direitos, ainda que a política definitiva de prazos esteja pendente.

9.3. A exclusão do CPF do perfil está disponível nas configurações do aplicativo e remove o CPF do perfil; snapshots já registrados em documentos fiscais são preservados pelo prazo de guarda fiscal aplicável, ainda pendente de confirmação. A remoção do avatar importado do Instagram está disponível na funcionalidade correspondente. A exclusão automática de conta ainda não está disponível; o pedido pode ser solicitado pelos canais de atendimento e será analisado com preservação dos registros legalmente exigíveis e com eliminação ou anonimização do que não precisar ser conservado.

9.4. Quando a exclusão não for possível por obrigação legal ou outra hipótese autorizada, o dado será isolado e mantido apenas para a finalidade legal que justificar a conservação, com acesso restrito.

## 10. SEGURANÇA DA INFORMAÇÃO

10.1. O JOGA adota medidas técnicas e administrativas para proteger os dados pessoais, incluindo: transmissão por HTTPS nos ambientes públicos; senha armazenada como hash Argon2id; tokens de sessão e renovação armazenados apenas como HMAC e com rotação/revogação; passkeys com chave privada no dispositivo; CPF cifrado com AES-256-GCM e hash HMAC para unicidade; armazenamento privado de avatar e fotos; controle de acesso por sessão e autorização por recurso no servidor; limitação de tentativas e bloqueios temporários; registro de auditoria de ações administrativas e sensíveis; logs da aplicação sem corpo de requisição e sem PII em claro.

10.2. Nenhum sistema é imune a incidentes. Em caso de incidente de segurança que possa acarretar risco ou dano relevante aos titulares, o JOGA adotará as medidas de contenção, investigação e comunicação à ANPD e aos titulares nos prazos e formas exigidos pela LGPD e pela Resolução CD/ANPD nº 15/2024. O procedimento interno de resposta a incidentes e a designação formal de responsáveis estão PENDENTES DE FORMALIZAÇÃO.

10.3. Os dados são processados em servidores e serviços contratados; o usuário também é responsável por proteger seu dispositivo, sua senha, suas passkeys e seus códigos de verificação, não os compartilhando com terceiros.

## 11. CRIANÇAS E ADOLESCENTES

11.1. O JOGA reconhece o melhor interesse da criança e do adolescente e a proteção integral prevista na Constituição, no ECA, na LGPD (art. 14), na Lei 15.211/2025 (ECA Digital) e no Decreto 12.880/2026. O tratamento de dados de crianças e adolescentes deve atender à finalidade, necessidade, transparência, segurança e prevenção a abuso e exploração.

11.2. Situação atual da Plataforma: o JOGA não solicita data de nascimento nem realiza, atualmente, aferição de idade ou verificação de idade; não possui, nesta versão, ferramentas específicas de supervisão parental, controle de tempo de uso, restrição de comunicação por faixa etária ou vínculo obrigatório de conta de adolescente a responsável legal. O aplicativo possui interação social por chat de lobby e de clã, convites, amigos, clãs e encontros presenciais em espaços esportivos, além de recursos competitivos e de localização aproximada. Essas características serão objeto de adequação específica às obrigações do ECA Digital, cujo cronograma e escopo estão PENDENTES DE IMPLEMENTAÇÃO.

11.3. Crianças (menores de 12 anos): o tratamento de dados de criança depende de consentimento específico e em destaque de pelo menos um dos pais ou responsável legal, salvo as hipóteses legais de dispensa (por exemplo, contato com os pais ou proteção da criança), e deve observar o melhor interesse. Enquanto não houver mecanismo de verificação e registro desse consentimento, crianças não devem criar conta nem utilizar a Plataforma sem acompanhamento e consentimento formal de seu responsável.

11.4. Adolescentes (12 a 18 anos incompletos): o uso deve ocorrer com ciência e supervisão dos pais ou responsáveis, respeitada a autonomia progressiva e o melhor interesse. O JOGA não utiliza dados de adolescentes para publicidade comportamental nem realiza perfilamento comercial. O tratamento de dados de adolescentes para as finalidades essenciais do serviço observa as bases legais da LGPD e as salvaguardas do ECA Digital, incluindo privacidade desde a concepção, avaliação de riscos e canais de denúncia.

11.5. O JOGA não oferece caixas de recompensa (loot boxes), apostas, conteúdo pornográfico, bebidas alcoólicas ou produtos proibidos a menores. Denúncias envolvendo crianças e adolescentes serão tratadas com prioridade e poderão ser comunicadas às autoridades competentes, nos termos da lei.

11.6. Pais e responsáveis podem exercer os direitos dos titulares em nome de crianças e adolescentes e comunicar situações de risco pelos canais de atendimento. Enquanto os canais humanos estiverem em implantação, o JOGA reconhece que essa limitação deve ser suprida com a definição de canal de atendimento e encarregado de dados.

## 12. DIREITOS DOS TITULARES E COMO EXERCÊ-LOS

12.1. Nos termos do artigo 18 da LGPD, o titular (ou seu representante legal) pode solicitar:
- confirmação da existência de tratamento;
- acesso aos dados;
- correção de dados incompletos, inexatos ou desatualizados;
- anonimização, bloqueio ou eliminação de dados desnecessários, excessivos ou tratados em desconformidade com a lei;
- portabilidade dos dados a outro fornecedor, mediante requisição expressa e observados os segredos comercial e industrial e a regulamentação da ANPD;
- eliminação dos dados tratados com base em consentimento, observadas as hipóteses legais de conservação;
- informação sobre as entidades públicas e privadas com as quais o JOGA compartilhou dados;
- informação sobre a possibilidade de não fornecer consentimento e suas consequências;
- revogação do consentimento;
- oposição a tratamento fundamentado em outra base legal, quando houver descumprimento da LGPD;
- revisão de decisões tomadas unicamente com base em tratamento automatizado que afetem seus interesses, nos termos do artigo 20 da LGPD;
- petição em defesa de direitos perante a ANPD.

12.2. **Procedimento atual.** O aplicativo possui telas de LGPD e exclusão de conta que orientam o pedido pelos canais de atendimento. Atualmente não há exportação automática nem exclusão automática de conta; o pedido deve ser encaminhado pelo canal de atendimento indicado no aplicativo (tela de ajuda e suporte), que está em implantação e PENDENTE DE DEFINIÇÃO DE CANAL. O JOGA responderá no prazo legal aplicável (em regra, até 15 dias para acesso/confirmação, nos termos do artigo 19 da LGPD), podendo solicitar informações razoáveis para confirmar a identidade do solicitante e evitar acesso indevido. Pedidos que exijam análise técnica ou jurídica poderão ter prazo justificado e comunicado ao titular.

12.3. O exercício de direitos é gratuito. O titular será informado sobre a impossibilidade de atendimento integral quando houver obrigação legal de conservação (por exemplo, registros fiscais, financeiros, de aceite, de auditoria ou de defesa em processos), indicando a base legal e o prazo aplicável.

12.4. O titular pode reclamar à ANPD pelos canais oficiais da Agência.

## 13. ALTERAÇÕES DA POLÍTICA DE PRIVACIDADE

13.1. Esta Política pode ser atualizada para refletir mudanças na legislação, na regulamentação da ANPD, nas funcionalidades, nos prestadores ou nas práticas de tratamento. A versão vigente, com data e número, ficará disponível no aplicativo e no site oficial, quando existir.

13.2. Alterações materiais serão comunicadas por aviso no aplicativo ou e-mail, com antecedência razoável quando aplicável. O uso continuado após a vigência da nova versão implica ciência nos termos da lei; quando a Lei exigir consentimento específico ou novo aceite contratual, o JOGA solicitará a manifestação do titular.

## 14. CONTATO

14.1. Dúvidas, solicitações de direitos, comunicações sobre privacidade e pedidos de informações podem ser dirigidos ao encarregado pelo tratamento de dados pessoais e ao canal de atendimento indicados no aplicativo. O controlador e o canal de atendimento estão identificados no quadro inicial desta Política (e-mail kramirodev@gmail.com); o contato do encarregado pelo tratamento de dados pessoais (DPO) permanece PENDENTE DE DEFINIÇÃO.

14.2. Em caso de emergência envolvendo risco à vida ou à segurança, o usuário deve acionar as autoridades competentes (por exemplo, polícia ou conselho tutelar), além de comunicar o JOGA pelos canais disponíveis.
