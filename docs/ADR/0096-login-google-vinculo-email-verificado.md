# ADR 0096 — Login com Google no Android, no painel web e vínculo por e-mail verificado

- **Status:** decisão do dono registrada na issue #390 (Q-170); implementação no código com testes de backend/mobile; credenciais OAuth do Google Cloud/Render configuradas em 27/12 (fora do repositório) e redirect nativo/assetlinks ajustados na #414 (Q-178); login/cadastro com Google no painel web (Q-192/#442) implementado no código com testes de backend/web, dependente da variável pública `JOGA_GOOGLE_WEB_CLIENT_ID` e do redirect URI do painel no Google Cloud; validação em build próprio Android e em navegador real pendente.
- **Data:** 2026-12-26 (atualizada em 2026-12-27, Q-178/#414 e Q-192/#442)
- **Decisores:** responsável pelo produto e equipe técnica.
- **Relaciona:** ADR 0050 (credencial de e-mail e senha), ADR 0059 (sessão mobile), issues #390, #414 e #442, `docs/atual/`, `docs/legal/`.

## Contexto

O dono decidiu implementar “Entrar com Google” agora, começando pelo Android
distribuído por APK direto, sem CNPJ e usando o CPF do responsável nos
documentos legais. A Play Store fica para depois e Apple/iOS terão decisão
própria posteriormente. As credenciais OAuth do Google Cloud (client IDs
públicos Web/Android) e a chave de assinatura própria foram configuradas em
27/12/2026 fora do repositório, com a flag e os client IDs também definidos no
ambiente do Render; nenhum segredo ou client ID real é versionado.

O app já tem login por e-mail e senha/OTP e passkey. Era necessário aceitar
uma identidade Google sem confiar em dados enviados pelo cliente, sem criar
uma segunda conta quando o e-mail verificado já existe no JOGA e sem guardar
segredos ou tokens do Google. Em 27/12/2026 o dono pediu que o cadastro/entrada
com Google existisse também no painel web autenticado (issue #442), com a
mesma regra de conta do app.

## Decisão

1. **Fluxo do app (Android):** o aplicativo obtém um ID token do Google por
   OAuth público usando `expo-auth-session`/Google Identity Services, com
   client IDs públicos de build (`EXPO_PUBLIC_GOOGLE_*`). O app não recebe
   Client Secret nem chave privada. O botão “Entrar com Google” só aparece no
   build Android próprio (oculto no Expo Go) quando a flag de build e os client
   IDs Web/Android estão definidos; sem eles o recurso fica desligado. O build
   Android declara também o scheme `com.jogaapp.mobile` para receber
   `com.jogaapp.mobile:/oauthredirect`, mantendo o deep link `joga://`; o
   `assetlinks.json` do painel usa o pacote `com.jogaapp.mobile` e o SHA-256
   da chave de assinatura própria.
2. **Contrato:** `POST /api/v1/auth/google` recebe `id_token` e os mesmos dados
   opcionais de dispositivo/instalação do login por e-mail, e responde o mesmo
   `TokenResponse` (access/refresh
   tokens emitidos pelo `SessionService` existente). O token Google não é
   devolvido, persistido nem registrado em log.
3. **Validação no servidor:** o backend valida o JWS com JWKS do Google por
   HTTPS (cache em memória com TTL e proteção contra atualização repetida):
   algoritmo `RS256`, `kid`/assinatura RSA, emissor
   `accounts.google.com`/`https://accounts.google.com`, audiência (`aud`/`azp`)
   em lista de client IDs configurados, `exp`/`iat`/`nbf` com tolerância
   configurável e `email_verified=true`. `sub`, e-mail e nome são usados
   somente depois da assinatura e das claims validadas. Falta de chave/JWKS
   responde `503 google_auth_unavailable`; token inválido responde
   `401 invalid_google_token`; flag desligada responde
   `503 google_auth_disabled`.
4. **Vínculo e criação de conta:** o e-mail é normalizado (trim/minúsculas,
   domínio punycode; sem remover pontos/sufixos `+`). Se houver credencial
   `UserEmail` ativa para esse e-mail, o login entra na mesma conta existente,
   sujeito a restrições/instalação, sem exigir `UserPassword`. Se não houver e
   o cadastro estiver aberto e permitido, cria `User` ativo, `UserEmail`
   verificado e `UserProfile` inicial (nome Google quando for válido), sem
   senha; o usuário pode definir senha depois pelo fluxo de redefinição. Se o
   cadastro estiver fechado/desabilitado, responde `403 signup_closed` ou
   `403 email_registration_disabled`; conta suspensa/restrita responde
   `403 account_restricted`. App e painel web usam o mesmo serviço de vínculo
   (`backend/app/modules/identity/google_accounts.py`), sem duplicar regra.
5. **Sessão e auditoria:** emite e persiste a mesma sessão/refresh rotativo do
   login atual, registra eventos de segurança sem token/e-mail/CPF e aplica
   limite de tentativas por IP. Nome de exibição do perfil Google pode ser
   usado apenas como sugestão inicial; nenhum outro dado da conta Google é
   solicitado e o backend não envia dados pessoais ao Google nesse fluxo.
6. **Legal e escopo:** sem CNPJ; os documentos legais identificam o
   responsável/controlador pelos dados fornecidos (nome, CPF, endereço, CEP,
   e-mail). A designação de encarregado (DPO) permanece pendente de decisão.
   Play Store e Apple/iOS ficam fora desta entrega. Os logins existentes por
   e-mail/senha/OTP e passkey permanecem inalterados.
7. **Painel web (Q-192/#442):** o botão “Entrar com Google” (login) ou “Criar
   conta com Google” (cadastro) aparece na tela de login do painel somente
   quando `JOGA_GOOGLE_AUTH_ENABLED=true`, `JOGA_GOOGLE_CLIENT_IDS` contém o
   client ID Web e `JOGA_GOOGLE_WEB_CLIENT_ID` está definido com esse mesmo
   valor público. `GET /api/v1/auth/web/google/config` devolve `enabled` e o
   client ID público (nunca segredo); sem configuração o botão fica oculto.
   O fluxo do navegador é um redirecionamento OIDC de página inteira para o
   endpoint público do Google com `response_type=id_token`, `scope=openid
   email profile`, `redirect_uri=<origem-do-painel>/login`, `state` e `nonce`
   aleatórios guardados em `sessionStorage` por até 10 minutos. Não há Client
   Secret no frontend nem no backend para esse fluxo, nem script de terceiros:
   a CSP e o `Cross-Origin-Opener-Policy` estritos do painel permanecem
   inalterados. No retorno, o painel confere `state`, remove o fragmento do
   histórico e envia o ID token e o nonce a `POST /api/v1/auth/web/google`. O
   backend valida o token com o mesmo verificador do app, exige o `nonce`
   correspondente e restringe a audiência ao client ID Web; aplica o mesmo
   vínculo/criação de conta, limite por IP (`google_login_ip`) e auditoria
   (`surface: "web"`), sem persistir/logar o token, e emite a mesma sessão do
   painel (access em memória, refresh rotativo em cookie HttpOnly
   `SameSite=Strict`, CSRF e capabilities de moderação/admin). Erros usam os
   mesmos códigos do app (`invalid_google_token`, `signup_closed`,
   `email_registration_disabled`, `account_restricted`,
   `google_auth_disabled`, `google_auth_unavailable`, `rate_limited`). No
   Google Cloud, o client OAuth Web do projeto `JOGA` precisa cadastrar os
   redirect URIs do painel (ex.: `https://joga-beta.onrender.com/login` e
   `http://localhost:5173/login`); o Render precisa das variáveis
   `JOGA_GOOGLE_AUTH_ENABLED=true`, `JOGA_GOOGLE_CLIENT_IDS` (Web + Android)
   e `JOGA_GOOGLE_WEB_CLIENT_ID` (Web). O painel continua autenticado e sem
   site público nem link de APK.

## Consequências

- O vínculo é pelo e-mail verificado, não pelo `sub` Google persistido; não
  há tabela nova de identidade social nesta entrega. Se no futuro for
  necessário trocar o e-mail da conta Google mantendo o mesmo vínculo, será
  preciso armazenar o identificador do provedor e registrar nova decisão.
- As credenciais OAuth (projeto Google Cloud, client Android com SHA-1 da
  chave de assinatura própria e client Web) e as variáveis de ambiente foram
  configuradas fora do repositório em 27/12/2026; o `assetlinks.json` do painel
  foi atualizado para o SHA-256 da chave própria. O botão fica desligado sem
  flag/client IDs e oculto no Expo Go; a validação de ponta a ponta ainda exige
  build próprio Android (Expo Go não comprova o login nativo).
- O backend e os documentos legais foram atualizados nesta branch; a
  validação em aparelho, a emissão do novo APK e a publicação dos termos
  revisados continuam sob responsabilidade da coordenação/dono.
- No painel web (Q-192/#442), login e cadastro com Google compartilham a mesma
  regra de conta e de sessão do login por e-mail/senha; a conta Google não
  cria vínculo social persistido (`sub` não é armazenado) e o `nonce` de uso
  único no retorno impede replay de ID token de outro início de fluxo. A
  validação de ponta a ponta em navegador real depende de configurar o client
  ID Web no Render e os redirect URIs `/login` no Google Cloud; sem isso o
  botão não aparece e o endpoint responde `google_auth_disabled`.
