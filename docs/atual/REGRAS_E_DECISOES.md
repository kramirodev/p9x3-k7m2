# Regras e decisões efetivas

**Atualizado em:** 26/12/2026

Esta página separa decisões de produto confirmadas do que está implementado agora. Onde a execução externa não foi verificada, não presume que esteja funcionando.

## Pagamentos e créditos

1. **Passe de Elite é a única compra habilitada no app.** O dono confirma que funciona no beta. O fluxo oferece Pix/cartão conforme a oferta apresentada e o passe ativo dura três meses.
2. **O Passe de Elite não entrega ingressos.** O contrato atual registra zero ingressos incluídos/concedidos. Não anunciar como recarga ou franquia de ingressos.
3. **Os demais pagamentos ficam bloqueados de propósito:** pacotes de ingressos, assinatura mensal, pagamento de reserva, pagamento de vaga, quitação com ingressos, rateio/cobrança do lobby fechado e demais pagamentos. Não remover esses gates nem descrevê-los como falhas que devem ser liberadas.
4. A carteira serve para consultar saldo/lotes/extrato; não oferece compra de pacote.
5. A lista do Passe contém “lobby privado” sem aplicação funcional atual. O usuário pode criar lobby fechado sem Passe; modos específicos consomem chave. O destino do benefício “lobby privado” é decisão futura do dono, não presumir remoção ou implementação.
6. “Ver meu Passe” e “Ver recibo” caem em “Em breve”; “Gerenciar” só abre a tela do passe; “Já paguei” apenas recarrega o estado, sem sincronizar a cobrança. São ajustes de clareza/fluxo, não motivo para bloquear a compra.

## Quadras e partidas

1. **Compatibilidade da fila:** o grupo só pode ser formado se todos aceitarem uma opção em comum. “Somente pública” não combina com “somente privada”; “qualquer” combina com ambas. O matchmaking deve garantir essa interseção.
2. **Ordem de formação e escolha:** primeiro encontrar jogadores suficientes e próximos conforme o formato (ex.: 10 no futebol 5x5). Depois calcular a média das localizações dos selecionados e tentar a quadra mais próxima dessa média, livre no horário e duração exatos; se não servir, tentar a próxima.
3. **Distância e espera:** aplicar limite máximo de distância por jogador, para a média não deixar alguém longe demais. Se não houver grupo ou quadra compatível, a fila continua procurando; isso é normal. O app deve mostrar espera clara, inclusive quando demorada, e permitir sair quando quiser.
4. **Sem escolha ou reserva pelo jogador:** no matchmaking, o sistema escolhe e o jogador não escolhe/troca quadra. Não existe botão para reservar a quadra da partida. Valem os temporizadores/check-in já definidos. Após a escolha, o app deve mostrar nome, endereço completo, fotos, “Abrir no mapa”, horário e custo; isso ainda está pendente no app.
5. **Lobby fechado:** é o único lugar previsto para participantes escolherem/trocarem quadra. A tela ainda não está disponível no app. Chaves funcionam: “Só convidados” é grátis; AUTO/“Entrar direto” e APROVAÇÃO/“Aprovar pedidos” consomem uma chave, devolvida em cancelamento. Pagamento/rateio ficam bloqueados de propósito.
6. **Quadra pública:** é grátis por definição. Explorar serve para descobrir/localizar e consultar horários de funcionamento, não para reservar uma quadra pública; ela pode ser usada livremente no horário de funcionamento. Pendências técnicas: cadastro/publicação ainda recusa preço zero e a vitrine precisa exibir os horários.
7. Reserva particular/pagamentos relacionados no app permanecem bloqueados de propósito no beta. Explorar uma quadra particular não habilita reserva ou pagamento.

## Competição, confiança e privacidade

- O app apresenta divisão/progresso/ranking, não o MMR numérico bruto.
- Trust Factor esportivo não é público. Índice de confiabilidade comercial de quadra é informação interna de operação/administração, não um selo ou nota pública.
- Segunda votação, contestação e confirmação do capitão precisam ser corrigidas para completar a jornada de resultados; resultado em disputa não deve ser anunciado como final.
- Check-in da partida e presença de reserva são fluxos separados hoje; não prometer um registro único.
- Honra pós-partida e avisos push no celular precisam ser corrigidos e verificados; sucesso local/central não confirma entrega ou registro no servidor/aparelho.

## Fonte e alcance

O código mobile está na versão **1.0.5**. A configuração atual do beta, provedores de e-mail/pagamento/mapas, execução do ciclo automático e disponibilidade do painel são **DESCONHECIDOS** nesta revisão. A confirmação do dono de que o Passe funciona no beta é a única confirmação de execução do beta usada aqui. Valores padrão do arquivo de deploy não substituem a configuração real do ambiente.
