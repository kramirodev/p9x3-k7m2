# Jornadas do usuário

**Revisado em:** 26/12/2026 · Aplicativo 1.0.5 no código.
“O que vê” descreve as telas/cópias presentes; quando uma tela contradiz o recurso, a limitação está explicitada.

| Jornada | Caminho e o que a pessoa vê | Onde funciona / onde para |
|---|---|---|
| Criar conta e entrar | Cadastro com e-mail, código e senha; depois login por e-mail/senha. Recuperação de senha por e-mail. A opção de passkey aparece em aparelho compatível. | Caminho implementado. Entrega do e-mail no ambiente do beta e suporte de passkey em cada plataforma: **DESCONHECIDO**. Telefone não é o acesso ativo do beta descrito pelo app. |
| Montar perfil | Preenche identidade, esportes/níveis, disponibilidade e região; pode usar localização. A busca por CEP e alguns dados avançados dependem do Passe. | Edição e leitura do perfil funcionam. CEP não equivale a mapa/rota de navegação. |
| Entrar na fila | Escolhe modalidade/formato e modo disponível, inicia a busca e pode sair/acompanhar o estado. | Entrada/saída e estado estão no app. A formação depende do processo de matchmaking; sua execução automática no beta é **DESCONHECIDA**. |
| Ser pareado e confirmar | Quando uma partida chega ao app, o jogador vê detalhes, confirma/recusa e usa chat/check-in. | Ações de partida estão implementadas. A quadra ainda não é selecionada pelo matchmaking; a tela pode indicar local pendente/definido na reserva, sem fornecer destino confirmado. |
| Encontrar quadra e reservar | Em Explorar, consulta quadras e detalhes. A jornada de quadra privada/reserva paga mostra indisponibilidade ou “Em breve”. | Descoberta funciona; reserva paga não conclui. Texto “Pública — grátis” não prova que existe opção pública gratuita: essa função não está implementada. |
| Comprar o Passe de Elite | Abre o Passe pela temporada/carteira, consulta a oferta, aceita os termos, escolhe Pix ou cartão (1x/3x quando disponível), acompanha o pagamento e volta para o estado ativo. | É o único pagamento que deve funcionar no app e o dono confirma que funciona no beta. Ativo por três meses; zero ingressos. Assinatura mensal/legada permanece bloqueada. Atalhos de gerenciamento/recibo podem cair em telas bloqueadas ou não oferecer gestão completa. |
| Ver carteira ou comprar ingressos | Abre Carteira para saldo, lotes e extrato. | Consulta funciona; compra de pacote de ingressos não está disponível. |
| Criar/entrar em lobby fechado | Cria o grupo: “Só convidados” não consome chave; “Entrar direto” ou “Aprovar pedidos” consome uma chave. Convida, entra ou pede entrada; o dono aprova/recusa e os membros usam o chat. | Fluxos básicos funcionam. Não exige Passe. Escolha/troca de quadra e formação da partida não estão disponíveis nessa tela. |
| Escolher quadra para grupo | A regra é restrita ao lobby fechado. | A tela de votação está oculta/incompleta. Matchmaking não é um lugar onde o jogador escolhe/troca; o sistema ainda não seleciona uma quadra concreta. |
| Relatar resultado ou contestar | O jogador consegue abrir o relato principal. | Segunda votação e disputa estão ocultas; o botão de contestação não completa uma jornada confiável. Se o caso exigir rodada/disputa, o app não oferece o fluxo necessário. |
| Registrar honra | A tela de honra pode mostrar confirmação local. | Há divergência conhecida entre o campo enviado pelo app e o esperado pelo servidor; a mensagem de sucesso não garante que a honra foi registrada. |
| Confirmar presença | Há check-in da partida e confirmação de presença de reserva em fluxos distintos. | Não são um único registro e podem divergir. Reserva e respectivo pagamento estão bloqueados no beta. |
| Receber avisos | Abre a central de notificações para consultar e marcar avisos. | Central interna funciona. Aviso push com app fechado não foi comprovado. |
| Amigos, clãs e segurança | Usa amizades, convites, chat, clãs, denúncia e consulta/contestação de medidas. | Ações existentes estão disponíveis conforme o estado/autorizações. Revisão da equipe depende do painel e da operação; disponibilidade do ambiente: **DESCONHECIDO**. |
| Exportar/apagar dados | Usa as opções de privacidade/conta apresentadas pelo app. | Os caminhos estão implementados no código; execução no ambiente real não foi testada nesta tarefa. |

## Referência de quadra

Não tratar “preferência pública” como endereço, reserva nem gratuidade. Hoje o matchmaking não entrega nome/endereço/foto de quadra confirmada. A regra é: o sistema define a quadra da partida de matchmaking; somente o lobby fechado pode oferecer ao grupo escolha/troca — e essa etapa ainda não está utilizável no app.
