# Jornadas do usuário

**Revisado em:** 26/12/2026 · Aplicativo 1.0.5 no código.
“O que vê” descreve as telas/cópias presentes; quando uma tela contradiz o recurso, a limitação está explicitada.

| Jornada | Caminho e o que a pessoa vê | Onde funciona / onde para |
|---|---|---|
| Criar conta e entrar | Cadastro com e-mail, código e senha; depois login por e-mail/senha. Recuperação de senha por e-mail. A opção de passkey aparece em aparelho compatível. | Caminho implementado. Entrega do e-mail no ambiente do beta e suporte de passkey em cada plataforma: **DESCONHECIDO**. Telefone não é o acesso ativo do beta descrito pelo app. |
| Montar perfil | Preenche identidade, esportes/níveis, disponibilidade e região; pode usar localização. A busca por CEP e alguns dados avançados dependem do Passe. | Edição e leitura do perfil funcionam. CEP não equivale a mapa/rota de navegação. |
| Entrar na fila | Escolhe modalidade/formato e preferência de quadra, inicia a busca e pode acompanhar ou sair quando quiser. | Entrada/saída funciona. A fila pode continuar procurando normalmente até haver jogadores e quadra compatíveis; espera longa deve ter estado claro. Execução automática no beta: **DESCONHECIDA**. |
| Ser pareado e confirmar | Quando uma partida chega ao app, o jogador vê detalhes, confirma/recusa e usa chat/check-in. | Preferências incompatíveis não podem ser agrupadas. O matchmaking escolhe a quadra; o jogador não escolhe/troca nem reserva por um botão nessa jornada. A seleção automática e a exibição completa do local ainda estão pendentes no app. |
| Descobrir/localizar quadra | Em Explorar, descobre/localiza quadras e deve consultar seus horários de funcionamento. | Pública é grátis por definição e pode ser usada no horário de funcionamento; Explorar não reserva quadra pública. A vitrine ainda precisa exibir horários, e o cadastro/publicação ainda recusa preço zero. Pagamento/reserva particular segue bloqueado de propósito no beta. |
| Comprar o Passe de Elite | Abre o Passe pela temporada/carteira, consulta a oferta, aceita os termos, escolhe Pix ou cartão (1x/3x quando disponível), acompanha o pagamento e volta para o estado ativo. | É o único pagamento que deve funcionar no app e o dono confirma que funciona no beta. Ativo por três meses; zero ingressos. Assinatura mensal/legada permanece bloqueada. “Ver meu Passe”/“Ver recibo” caem em “Em breve”; “Gerenciar” só abre a tela do passe e “Já paguei” apenas recarrega o estado. |
| Ver carteira ou comprar ingressos | Abre Carteira para saldo, lotes e extrato. | Consulta funciona; compra de pacote de ingressos não está disponível. |
| Criar/entrar em lobby fechado | Cria o grupo: “Só convidados” é grátis; “Entrar direto”/AUTO ou “Aprovar pedidos” consome uma chave. Convida, entra ou pede entrada; o dono aprova/recusa e os membros usam o chat. | Chaves têm saldo/tela e são devolvidas em cancelamento. Pagamento/rateio ficam bloqueados de propósito. O lobby fechado é o único lugar previsto para escolher/trocar quadra, mas a tela está indisponível. |
| Escolher quadra para grupo | A regra é restrita ao lobby fechado. | A tela de votação está oculta/incompleta. No matchmaking o sistema escolhe, sem opção para o jogador escolher/trocar. |
| Relatar resultado ou contestar | O jogador consegue abrir o relato principal. | Segunda votação, contestação e confirmação do capitão precisam ser corrigidas; o fluxo não está completo no app. |
| Registrar honra | A tela de honra pode mostrar confirmação local. | Há divergência conhecida entre o campo enviado pelo app e o esperado pelo servidor; precisa ser corrigida e verificada, pois a mensagem de sucesso não garante o registro. |
| Confirmar presença | Há check-in da partida e confirmação de presença de reserva em fluxos distintos. | Não são um único registro e podem divergir. Reserva e respectivo pagamento estão bloqueados no beta. |
| Receber avisos | Abre a central de notificações para consultar e marcar avisos. | Central interna funciona. Avisos no celular com app fechado precisam ser corrigidos e verificados; não foram comprovados ponta a ponta. |
| Amigos, clãs e segurança | Usa amizades, convites, chat, clãs, denúncia e consulta/contestação de medidas. | Ações existentes estão disponíveis conforme o estado/autorizações. Revisão da equipe depende do painel e da operação; disponibilidade do ambiente: **DESCONHECIDO**. |
| Exportar/apagar dados | Usa as opções de privacidade/conta apresentadas pelo app. | Os caminhos estão implementados no código; execução no ambiente real não foi testada nesta tarefa. |

## Como o matchmaking escolhe

1. Primeiro procura jogadores suficientes e próximos para o formato (por exemplo, 10 no futebol 5x5).
2. Só forma grupo se houver uma opção de quadra compatível entre todos: somente pública não combina com somente privada; “qualquer” combina com pública ou privada.
3. Entre os jogadores selecionados, calcula a média das localizações e tenta primeiro a quadra mais próxima dessa média que esteja livre no horário e duração exatos; se não servir, tenta a seguinte.
4. Um limite máximo de distância por jogador evita que a média deixe alguém longe demais. Se ainda não houver jogadores, quadra ou partida compatível, a fila continua buscando; isso é estado normal, e o usuário pode sair a qualquer momento. Espera longa deve ter comunicação clara.
5. Não existe botão para reservar uma quadra no matchmaking. Depois da escolha, o app ainda precisa mostrar nome, endereço completo, fotos, “Abrir no mapa”, horário e custo. Valem os temporizadores e o check-in já definidos para a partida.

Explorar quadras públicas serve para descobrir/localizar e consultar horários de funcionamento, não para reservar. Quadra pública é grátis por definição; horário aberto é o que importa.
