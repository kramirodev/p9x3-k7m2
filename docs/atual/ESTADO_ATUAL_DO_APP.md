# Estado atual do app JOGA

**Revisado em:** 26/12/2026 · **Versão mobile no código:** 1.0.5

O JOGA é um app mobile para encontrar pessoas e organizar partidas esportivas, com comunidade, descoberta de quadras, temporada e um painel web autenticado para operação. Esta página descreve o que chega ao jogador, não tudo o que existe no backend.

**Limite da verificação:** o código foi inspecionado; o app/beta em execução não foi acessado nesta tarefa. O dono confirma que o Passe de Elite funciona no beta. Disponibilidade de provedores, workers e configurações do ambiente do beta é **DESCONHECIDA** quando não indicada abaixo.

## Áreas e situação

| Área | Status | O que existe e limite atual |
|---|---|---|
| Conta e acesso | Funcionando | Cadastro e recuperação por e-mail com código; acesso por e-mail e senha. Passkey aparece onde o aparelho/ambiente oferece suporte. Telefone não é o caminho ativo no beta descrito pelo app. Entrega de e-mail em produção: **DESCONHECIDO**. |
| Perfil e preferências | Funcionando | Perfil esportivo, modalidades, níveis, disponibilidade, região e identidade visual. Localização é usada no contexto da busca; CEP e recursos associados ao Passe têm regra própria. |
| Fila | Funcionando, com etapa de quadra pendente | Entrar/sair, indicar esporte/formato e acompanhar a busca. No beta, o código força a busca por quadra pública. A regra geral exige jogadores suficientes próximos e preferências compatíveis; o sistema seleciona a quadra e o jogador não escolhe/troca no matchmaking. A escolha automática e a apresentação do destino ainda não estão completas no app. |
| Formação de partida | Em revisão | Há lógica e script de matchmaking. O ciclo central de rotinas é iniciado pelo `deploy/start.sh` (worker `workers.automatic_cycle`, padrão ~5 min, sem tempo real); execução real no beta é **DESCONHECIDO**. |
| Partidas e lobby de matchmaking | Funcionando, com etapa de quadra pendente | Telas de partidas, aceitar/recusar, chat e check-in estão no app. O matchmaking ainda não associa nem apresenta uma quadra concreta. Não existe botão para reservar a quadra da partida; valem os temporizadores e check-in do fluxo de partida. |
| Explorar quadras | Funcionando, com pendência de horário | Serve para descoberta/localização. Quadra pública é grátis por definição e pode ser usada no horário de funcionamento; a vitrine ainda precisa exibir esses horários. Explorar não reserva quadra pública. Cadastro/publicação ainda recusa preço zero. |
| Reserva particular e pagamentos de quadra/vaga | Bloqueado de propósito no beta | O app informa indisponibilidade para quadras privadas e bloqueia ações de cobrança. Não conclui pagamento de reserva, de vaga ou quitação com ingressos. |
| Lobbies fechados | Funcionando, parcialmente | Criação “Só convidados” é grátis; “Entrar direto”/AUTO ou “Aprovar pedidos” consome uma chave, devolvida em cancelamento. Saldo e tela de chaves funcionam. A votação/seleção de quadra está oculta no app. Rateio e pagamentos permanecem bloqueados de propósito. |
| Passe de Elite | Funcionando; único pagamento habilitado | O app apresenta oferta e compra por Pix ou cartão (1x/3x quando disponível), acompanha o estado e mostra o passe ativo/validade. Dura três meses e não concede ingressos. Assinatura mensal e passe legado estão bloqueados. “Ver meu Passe”/“Ver recibo” caem em “Em breve”; “Gerenciar” só abre a tela e “Já paguei” apenas recarrega o estado. Dono confirma funcionamento no beta; provedor/configuração: **DESCONHECIDO**. |
| Carteira e ingressos | Funcionando para consulta; compra bloqueada | Mostra saldo, lotes e extrato. Compra de pacotes de ingressos não está disponível. O passe não deve ser interpretado como recarga de ingressos. |
| Temporada, progresso e ranking | Funcionando, com limites | Há progresso/XP, trilha, missões, sequência, insígnias e leitura de divisão/ranking. MMR numérico bruto não é exibido. Fechamento/virada automática de temporada no beta: **DESCONHECIDO**. |
| Resultado e rating | Em breve | É possível chegar ao relato principal, mas segunda votação, disputa/contestação e confirmação do capitão não têm fluxo completo no app. No backend, o rating é aplicado ao finalizar o resultado, não por um passo de app visível. |
| Honra pós-partida | Em revisão | O app pode mostrar sucesso sem confirmação equivalente no servidor; precisa ser corrigido e verificado antes de tratar a honra como registrada. |
| Amigos, chat e clãs | Funcionando, parcialmente | Há amigos, convites, bloqueios, chats por contexto e telas de clã. Algumas operações avançadas de clã/moderação podem depender do painel ou de rotinas externas. |
| Notificações | Funcionando dentro do app; push precisa correção | A central interna lista e marca avisos. Avisos no celular com app fechado precisam ser corrigidos e verificados; não foram comprovados ponta a ponta. |
| Moderação e privacidade | Funcionando, parcialmente | Denúncia, consulta de medidas/recurso e recursos de privacidade estão implementados no app; a equipe dispõe de telas administrativas de moderação. Disponibilidade operacional do painel no beta: **DESCONHECIDO**. |
| Painel web e administração | Em revisão | Existem telas autenticadas no código para organizações, quadras, agenda/reservas, finanças, administração/moderação e saúde dos processos automáticos. Disponibilidade no beta: **DESCONHECIDO**. Não é um site público de jogadores; o painel não oferece votação de quadra dos lobbies fechados. |
| Processos automáticos | Em revisão | O `deploy/start.sh` inicia o ciclo automático (`workers.automatic_cycle`, intervalo padrão de ~5 min, timeout por rotina e estado de atenção por atraso), que reutiliza scripts de reservas, matchmaking, partidas/resultados, MMR, temporada, passe, webhooks, repasses, reativações e analytics. Há endpoint e tela admin de saúde (`GET /api/v1/admin/automation/health`, `/admin/automation`); o worker de avisos push segue separado. Execução real no beta e entrega push: **DESCONHECIDO**; não há promessa de tempo real nem supervisor próprio se o worker cair. |

## Observações que evitam promessas indevidas

- Matchmaking exige uma quantidade suficiente de jogadores próximos, preferências compatíveis e uma quadra disponível no horário/duração exatos. Escolhe a mais próxima da média das localizações; se não servir, tenta a seguinte. Sem combinação, a fila continua procurando e a pessoa pode sair quando quiser.
- A distância máxima individual deve impedir que a média deixe alguém longe demais; espera longa precisa ter estado claro. Critérios e experiência de fila estão detalhados em [Regras e decisões](REGRAS_E_DECISOES.md).
- Ao selecionar a quadra, o app ainda precisa apresentar nome, endereço completo, fotos, mapa, horário e custo.
- Pública é grátis por definição e o horário de funcionamento importa. Cadastro/publicação ainda recusa preço zero e a vitrine precisa exibir os horários. Explorar não é reserva de quadra pública.
- Lobby fechado é o único lugar previsto para o grupo escolher/trocar quadra; a tela ainda está oculta. Rateio e pagamentos ficam bloqueados de propósito.
- A lista do Passe inclui “lobby privado” como benefício sem aplicação funcional atual; a decisão de mantê-lo, removê-lo ou fazê-lo valer fica para o dono. Rede, CEP, estatísticas avançadas e trilha/cosméticos do passe têm aplicação no sistema.
- Trust Factor esportivo e índice de confiabilidade comercial da quadra são sinais internos; não são números públicos do perfil. O índice comercial é voltado à operação/administração.

## Base de verificação

Versão e gates: `mobile/app.json`, `mobile/src/state/betaMoney.ts`, `mobile/src/state/betaCourt.ts`. Fluxos mobile: `mobile/src/screens/`. Regras do passe, lobbies, resultados e indicadores: módulos correspondentes em `backend/app/modules/`. Rotinas: `backend/scripts/`, `deploy/start.sh`, `backend/workers/automatic_cycle.py` e `.github/workflows/`. Saúde das rotinas no painel: `web/src/pages/admin/AdminAutomationHealthPage.tsx`.
