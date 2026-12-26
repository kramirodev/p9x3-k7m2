# Regras e decisões efetivas

**Atualizado em:** 26/12/2026

Esta página separa decisões de produto confirmadas do que está implementado agora. Onde a execução externa não foi verificada, não presume que esteja funcionando.

## Pagamentos e créditos

1. **Passe de Elite é a única compra habilitada no app.** O dono confirma que funciona no beta. O fluxo oferece Pix/cartão conforme a oferta apresentada e o passe ativo dura três meses.
2. **O Passe de Elite não entrega ingressos.** O contrato atual registra zero ingressos incluídos/concedidos. Não anunciar como recarga ou franquia de ingressos.
3. **Os demais pagamentos ficam bloqueados de propósito:** pacotes de ingressos, assinatura mensal, pagamento de reserva, pagamento de vaga, quitação com ingressos, rateio/cobrança do lobby fechado e demais pagamentos. Não remover esses gates nem descrevê-los como falhas que devem ser liberadas.
4. A carteira serve para consultar saldo/lotes/extrato; não oferece compra de pacote.
5. A lista do Passe contém benefícios sem aplicação funcional atual (“lobby privado” e “card do perfil”). Não prometer esses itens como vantagens ativas. O usuário pode criar lobby fechado sem Passe; modos específicos podem consumir chave.
6. Tela de recibo/gestão do Passe e alguns atalhos ainda não representam gestão completa. A tela do passe mostra estado/validade; os atalhos bloqueados devem ser tratados como pendência de interface, não como motivo para bloquear a compra.

## Quadras e partidas

1. **A quadra do matchmaking deve ser definida pelo sistema.** O jogador não escolhe ou troca a quadra durante a busca/partida.
2. **Só o lobby fechado é o lugar previsto para o grupo escolher ou trocar quadra.** A funcionalidade visual ainda não está disponível no app, mesmo havendo regras/rotas no backend.
3. **Estado atual:** o matchmaking ainda não associa uma quadra concreta à partida. Preferência “pública” não é seleção, reserva nem endereço confirmado.
4. **Quadra pública gratuita não está implementada.** A interface pode exibir “Pública — grátis”, mas o texto não é regra de negócio nem prova de disponibilidade. Não prometer gratuidade até existir cadastro, autorização e fluxo compatíveis.
5. Reserva de quadra e pagamentos relacionados permanecem bloqueados no beta. Descoberta de quadras não implica reserva.

## Competição, confiança e privacidade

- O app apresenta divisão/progresso/ranking, não o MMR numérico bruto.
- Trust Factor esportivo não é público. Índice de confiabilidade comercial de quadra é informação interna de operação/administração, não um selo ou nota pública.
- Resultado em disputa não deve ser anunciado como final; segunda rodada e contestação ainda não têm jornada completa no app.
- Check-in da partida e presença de reserva são fluxos separados hoje; não prometer um registro único.
- A honra não deve ser tratada como registrada só porque a tela confirmou localmente.

## Fonte e alcance

O código mobile está na versão **1.0.5**. A configuração atual do beta, provedores de e-mail/pagamento/mapas, cron externo e disponibilidade do painel são **DESCONHECIDOS** nesta revisão. A confirmação do dono de que o Passe funciona no beta é a única confirmação de execução do beta usada aqui. Valores padrão do arquivo de deploy não substituem a configuração real do ambiente.
