# Regras e decisões efetivas

**Atualizado em:** 26/12/2026

Esta página separa decisões de produto confirmadas do que está implementado no código, do que aguarda validação em aparelho/Expo Go/beta e do que ainda depende de issue. Código mergeado não prova execução no beta.

## Pagamentos e créditos

1. **Passe de Elite é a única compra habilitada no app.** O dono confirma que funciona no beta. O fluxo oferece Pix/cartão conforme a oferta apresentada e o passe ativo dura três meses. Código mergeado; provedor/configuração do ambiente: **DESCONHECIDO**.
2. **O Passe de Elite não entrega ingressos.** O contrato atual registra zero ingressos incluídos/concedidos. Não anunciar como recarga ou franquia de ingressos.
3. **Os demais pagamentos ficam bloqueados de propósito:** pacotes de ingressos, assinatura mensal, pagamento de reserva, pagamento de vaga, quitação com ingressos, rateio/cobrança do lobby fechado e demais pagamentos. Não remover esses gates nem descrevê-los como falhas que devem ser liberadas.
4. A carteira serve para consultar saldo/lotes/extrato; não oferece compra de pacote.
5. **Benefício “Lobby privado” do Passe (Q-161/#376, código mergeado; validação Expo Go pendente):** com o Passe de Elite ativo, criar lobby em “Entrar direto”/AUTO ou “Aprovar pedidos”/APPROVAL não gasta chave; “Só convidados” continua grátis para todos. Para quem não tem o Passe, os modos de fila continuam reservando 1 chave (consumida na confirmação e devolvida em cancelamento). Assinatura mensal/legada não libera o benefício.
6. **Clareza do Passe (Q-161/Q-168, código mergeado; validação Expo Go pendente):** “Ver meu Passe de Elite” relê o estado e abre a tela do passe; “Ver recibo”/“Ver comprovante” abrem o recibo interno no próprio checkout após o pagamento; “Já paguei” sincroniza a cobrança no servidor antes de reler o estado. O recibo é interno, sem documento fiscal. Fluxos legados de assinatura mensal continuam bloqueados de propósito.

## Quadras e partidas

1. **Compatibilidade da fila:** o grupo só pode ser formado se todos aceitarem uma opção em comum. “Somente pública” não combina com “somente privada”; “qualquer” combina com ambas. O matchmaking garante essa interseção no código (Q-154, código mergeado; validação Expo Go pendente).
2. **Ordem de formação e escolha:** primeiro encontrar jogadores suficientes e próximos conforme o formato (ex.: 10 no futebol 5x5). Depois calcular a média das localizações dos selecionados e tentar a quadra mais próxima dessa média, livre no horário e duração exatos; se não servir, tentar a próxima (Q-154, código mergeado; validação Expo Go pendente).
3. **Distância individual e espera:** cada jogador precisa estar dentro do próprio raio até a quadra escolhida, limitado ao teto de 30 km do servidor (`JOGA_MATCHMAKING_MAX_RADIUS_KM`, padrão 30); a média não pode esconder alguém fora do próprio raio. Se não houver grupo ou quadra compatível, a fila continua procurando; isso é normal. O app deve mostrar espera clara, inclusive quando demorada, e permitir sair quando quiser. Código mergeado (Q-154); validação Expo Go pendente.
4. **Sem escolha ou reserva pelo jogador:** no matchmaking, o sistema escolhe e o jogador não escolhe/troca quadra. Não existe botão para reservar a quadra da partida. Valem os temporizadores/check-in já definidos. A quadra escolhida é exibida no lobby/partida e no histórico/detalhe com nome, endereço completo, fotos, “Abrir no mapa”, data/horário, custo e selo pública/privada (Q-155, código mergeado; validação Expo Go pendente).
5. **Lobby fechado:** é o único lugar previsto para participantes escolherem/trocarem quadra. Decisão do dono: liberar a votação/escolha de quadra no lobby fechado mesmo com pagamento/rateio bloqueados; implementação pendente (#377), e hoje a tela continua oculta no app. Chaves funcionam: “Só convidados” é grátis; AUTO/“Entrar direto” e APROVAÇÃO/“Aprovar pedidos” consomem uma chave, devolvida em cancelamento. Benefício “Lobby privado” do Passe: ver seção de pagamentos (Q-161/#376, código mergeado; validação Expo Go pendente). Pagamento/rateio ficam bloqueados de propósito.
6. **Quadra pública:** é grátis por definição. Explorar serve para descobrir/localizar e consultar horários de funcionamento, não para reservar uma quadra pública; ela pode ser usada livremente no horário de funcionamento. Q-160 (código mergeado; validação Expo Go pendente): cadastro/publicação aceita preço zero e vitrine/detalhe exibem os horários (ou aviso de horário não cadastrado). **Expediente comercial tem prioridade no matchmaking quando existir e a exibição deve ser unificada como “Horário de funcionamento”:** decisão confirmada, implementação pendente (#391).
7. Reserva particular/pagamentos relacionados no app permanecem bloqueados de propósito no beta. Explorar uma quadra particular não habilita reserva ou pagamento.

## Competição, confiança e privacidade

- O app apresenta divisão/progresso/ranking, não o MMR numérico bruto.
- Trust Factor esportivo não é público. Índice de confiabilidade comercial de quadra é informação interna de operação/administração, não um selo ou nota pública.
- **Resultados (Q-156, código mergeado; validação Expo Go pendente):** relato principal, segunda votação/rodada quando aberta pelo servidor, contestação/disputa com evidência e confirmação do capitão foram implementados no app. Resultado em disputa não altera MMR e não deve ser anunciado como final; o rating é aplicado ao finalizar o resultado.
- **Honra pós-partida (Q-157, código mergeado; validação Expo Go pendente):** o envio segue o contrato do servidor e a tela só confirma envio/pulo após reler `/matches/{id}/honors`; falha ou pulo não vira sucesso. Validar em aparelho/Expo Go antes de tratar como comprovado ponta a ponta.
- **Presença única por localização (Q-163/#378, código mergeado; validação Expo Go pendente):** presença é localização — GPS/geofence validado no servidor ou confirmação pela recepção da quadra (fallback do estabelecimento). O mesmo registro vale para partida e reserva vinculada e não há segundo check-in independente; botão sem localização não confirma presença. Presente libera resultado/elegibilidade, Trust e XP; ausência no fechamento em T-30m vira `NO_SHOW`/`no_show` nos dois lados, com Trust, substituição e sem reembolso conforme a ADR 0039. No lobby fechado vale a mesma confirmação e regra de ausência combinada, sem cancelar reserva paga por confirmação esquecida. O repasse segue a ADR 0040 (liberação no horário da reserva, independentemente do comparecimento); nenhuma regra nova de repasse foi criada.
- **Avisos push obrigatórios (decisão confirmada):** partida formada, prazo/check-in, resultado aberto/contestação e convite/pedido de lobby. O código de token Expo, registro/revogação e deep links está mergeado (Q-158), mas a configuração do provedor/build e a validação em aparelho estão pendentes. A central interna segue funcionando como fonte de verdade; não declarar push ponta a ponta sem validação.

## Conta e acesso

- **Google Auth (em andamento, #390):** decisão sem CNPJ, mesmo e-mail = mesma conta; Play Store e iOS depois. Ainda não está implementado no app; não anunciar como disponível. Enquanto isso valem e-mail/senha, código por e-mail e passkey onde houver suporte.

## Site público e download

- **Não há site público/vitrine para jogadores.** O painel web é autenticado e ferramenta de gestão; não é site público.
- **Rotas ocultas de download do APK (Q-172, código mergeado):** `GET /baixar` (arm64, 64 bits) e `GET /baixar/32` (armv7, 32 bits), via Caddy → backend, fora de `/api/v1`, sem autenticação e sem link no painel. Hoje, sem `JOGA_ANDROID_DOWNLOAD_URL_ARM64`/`JOGA_ANDROID_DOWNLOAD_URL_ARMV7`, respondem `204` sem corpo; com URL HTTPS configurada, respondem `302` direto ao APK, sem página intermediária. Isso não autoriza interface web pública.

## Fonte e alcance

O código mobile está na versão **1.0.5**; o novo APK **1.0.6 ainda não foi gerado**. A configuração atual do beta, provedores de e-mail/pagamento/mapas, execução do ciclo automático, entrega push e disponibilidade do painel são **DESCONHECIDOS** nesta revisão. A confirmação do dono de que o Passe funciona no beta é a única confirmação de execução do beta usada aqui. Valores padrão do arquivo de deploy não substituem a configuração real do ambiente.
