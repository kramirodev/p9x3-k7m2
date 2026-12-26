# Estado atual do app JOGA

**Revisado em:** 26/12/2026 · **Versão mobile no código:** 1.0.5

O JOGA é um app mobile para encontrar pessoas e organizar partidas esportivas, com comunidade, descoberta de quadras, temporada e um painel web autenticado para operação. Esta página descreve o que chega ao jogador, não tudo o que existe no backend.

**Limite da verificação:** o código foi inspecionado; o app/beta em execução não foi acessado nesta tarefa. O dono confirma que o Passe de Elite funciona no beta. Disponibilidade de provedores, workers e configurações do ambiente do beta é **DESCONHECIDA** quando não indicada abaixo.

## Áreas e situação

| Área | Status | O que existe e limite atual |
|---|---|---|
| Conta e acesso | Funcionando | Cadastro e recuperação por e-mail com código; acesso por e-mail e senha. Passkey aparece onde o aparelho/ambiente oferece suporte. Telefone não é o caminho ativo no beta descrito pelo app. Entrega de e-mail em produção: **DESCONHECIDO**. |
| Perfil e preferências | Funcionando | Perfil esportivo, modalidades, níveis, disponibilidade, região e identidade visual. Localização é usada no contexto da busca; CEP e recursos associados ao Passe têm regra própria. |
| Fila | Funcionando | Entrar/sair, indicar esporte/formato e acompanhar a busca. No beta, a preferência da busca é forçada para quadra pública; isso não significa que exista quadra concreta selecionada ou reservada. |
| Formação de partida | Em revisão | Há lógica e script de matchmaking. Não há agendamento do ciclo central versionado no repositório; execução no beta fora dele é **DESCONHECIDA**. |
| Partidas e lobby de matchmaking | Funcionando, com limites | Telas de partidas, aceitar/recusar, chat e check-in estão no app. O matchmaking ainda não associa uma quadra nem informa um destino confirmado. A regra de produto é que o sistema/matchmaking defina a quadra; o jogador não escolhe ou troca quadra nessa jornada. |
| Explorar quadras | Funcionando, com texto conflitante | A área Explorar e a consulta de quadras existem. Não confundir listagem com disponibilidade garantida ou reserva confirmada. O app contém texto “Pública — grátis”, mas quadra pública gratuita não está implementada; não considerar essa gratuidade um fato. |
| Reservas e pagamentos de quadra/vaga | Bloqueado de propósito no beta | O app informa indisponibilidade para quadras privadas e bloqueia ações de cobrança. Não conclui pagamento da reserva, pagamento de vaga ou quitação com ingressos. |
| Lobbies fechados | Funcionando, parcialmente | É possível criar e localizar grupos, convidar/entrar e administrar pedidos de entrada. A jornada no app não chega à votação/seleção de quadra: a tela de votação está oculta. Rateio e pagamentos não estão disponíveis. Só lobby fechado pode permitir escolha/troca de quadra quando essa etapa for exposta. |
| Passe de Elite | Funcionando; único pagamento habilitado | O app apresenta oferta e compra por Pix ou cartão (1x/3x quando disponível), acompanha o estado e mostra o passe ativo/validade. Dura três meses e não concede ingressos. Assinatura mensal e passe legado estão bloqueados. Dono confirma funcionamento no beta; provedor e configuração do ambiente: **DESCONHECIDO**. |
| Carteira e ingressos | Funcionando para consulta; compra bloqueada | Mostra saldo, lotes e extrato. Compra de pacotes de ingressos não está disponível. O passe não deve ser interpretado como recarga de ingressos. |
| Temporada, progresso e ranking | Funcionando, com limites | Há progresso/XP, trilha, missões, sequência, insígnias e leitura de divisão/ranking. MMR numérico bruto não é exibido. Fechamento/virada automática de temporada no beta: **DESCONHECIDO**. |
| Resultado e rating | Em breve | É possível chegar ao relato principal, mas segunda rodada e disputa estão ocultas/incompletas no app; a jornada para quando precisa dessas etapas. No backend, o rating é aplicado ao finalizar o resultado, não por um passo de app visível. |
| Honra pós-partida | Em revisão | O app pode mostrar sucesso sem confirmação equivalente no servidor; não tratar a honra como registrada até correção e verificação. |
| Amigos, chat e clãs | Funcionando, parcialmente | Há amigos, convites, bloqueios, chats por contexto e telas de clã. Algumas operações avançadas de clã/moderação podem depender do painel ou de rotinas externas. |
| Notificações | Funcionando dentro do app; push em revisão | A central interna lista e marca avisos. Recebimento confiável no celular com app fechado não foi comprovado. |
| Moderação e privacidade | Funcionando, parcialmente | Denúncia, consulta de medidas/recurso e recursos de privacidade estão implementados no app; a equipe dispõe de telas administrativas de moderação. Disponibilidade operacional do painel no beta: **DESCONHECIDO**. |
| Painel web e administração | Em revisão | Existem telas autenticadas no código para organizações, quadras, agenda/reservas, finanças e administração/moderação. Disponibilidade no beta: **DESCONHECIDO**. Não é um site público de jogadores; o painel não oferece votação de quadra dos lobbies fechados. |
| Processos automáticos | Em revisão | Há scripts para matchmaking, prazos, reservas, resultados, repasses, temporada e outras rotinas. O repositório agenda algumas rotinas de e-mail/limpeza e keepalive, mas não agenda o ciclo central de partidas/reservas. Cron externo e execução real no beta: **DESCONHECIDO**. |

## Observações que evitam promessas indevidas

- A preferência “quadra pública” da fila não é uma quadra escolhida; o matchmaking atual não preenche a quadra da partida.
- Escolher ou trocar uma quadra não pertence à fila/matchmaking como ação do jogador. A única exceção prevista é o lobby fechado, cuja tela de votação ainda não está disponível no app.
- “Pública — grátis” é texto de interface em conflito com o que pode ser cadastrado/reservado. A funcionalidade gratuita não está implementada.
- A lista de benefícios do Passe inclui “lobby privado” e “card do perfil”, embora essas vantagens não sejam aplicadas como bloqueios funcionais hoje. Rede, CEP, estatísticas avançadas e trilha/cosméticos do passe têm aplicação no sistema.
- Trust Factor esportivo e índice de confiabilidade comercial da quadra são sinais internos; não são números públicos do perfil. O índice comercial é voltado à operação/administração.

## Base de verificação

Versão e gates: `mobile/app.json`, `mobile/src/state/betaMoney.ts`, `mobile/src/state/betaCourt.ts`. Fluxos mobile: `mobile/src/screens/`. Regras do passe, lobbies, resultados e indicadores: módulos correspondentes em `backend/app/modules/`. Rotinas: `backend/scripts/` e `.github/workflows/`.
