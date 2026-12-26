# Arquitetura simples e atual

**Revisado em:** 26/12/2026. Esta é uma visão do código; não comprova hospedagem, configuração ou operação do beta.

## Como as partes conversam

```text
App mobile do jogador ─┐
                      ├── API do JOGA ─── PostgreSQL/PostGIS
Painel web autenticado ┘        │
                                ├── processos/scripts de apoio
                                └── serviços externos configurados
```

O app e o painel usam a API; não acessam o banco diretamente. O backend concentra regras e permissões. Há comunicação em tempo real para alguns eventos; a presença de um recurso no código não prova que esteja ativo em todos os ambientes.

## Regra do matchmaking e quadras

Para formar um grupo, a API deve encontrar jogadores suficientes/próximos para o formato e uma categoria de quadra compatível com todos: somente pública não combina com somente privada; “qualquer” combina com ambas. Em seguida, prioriza a quadra livre no horário/duração exatos mais próxima da média das localizações dos selecionados, tenta a seguinte se necessário e respeita um limite máximo de distância por jogador. Sem combinação, a fila continua buscando; espera longa deve ser comunicada e o jogador pode sair. A escolha é do sistema, sem botão de escolha/troca ou reserva pelo jogador.

Pública é grátis por definição. Explorar serve para descobrir/localizar e consultar horários, não reservar quadra pública. A vitrine ainda precisa exibir os horários e o cadastro/publicação precisa aceitar preço zero. Após o matchmaking escolher, o app ainda precisa exibir quadra, endereço completo, fotos, mapa, horário e custo.

## Onde ficam os dados principais

| Informação | Responsabilidade principal |
|---|---|
| Contas, credenciais e sessões | Identidade e autenticação |
| Perfil, esportes, disponibilidade e região | Perfil e descoberta |
| Fila, lobbies, partidas, check-ins e resultados | Matchmaking e partidas |
| Organizações, quadras, espaços e horários | Operação de quadras |
| Reservas, cobranças, saldo/extrato e repasses | Reservas e financeiro |
| Passe, progresso, XP, temporada e cosméticos | Catálogo/temporada |
| Amigos, convites, mensagens e clãs | Social e comunidade |
| Denúncias, medidas e recursos | Moderação e privacidade |

O PostgreSQL é a base de estado persistente; PostGIS atende consultas geográficas. O código de configuração aponta para PostgreSQL. Redis não consta nas dependências travadas do backend; se for desejado descrever Redis como serviço ativo, isso exige confirmação separada.

## Serviços externos

| Serviço | O que o código prevê/usa | O que não foi confirmado |
|---|---|---|
| E-mail | Código para cadastro/recuperação e processo de envio configurável. | Provedor e entrega atual no beta: **DESCONHECIDO**. Configuração de workflow não prova ambiente de produção. |
| Pagamentos | Checkout do Passe de Elite por Pix/cartão; outros pagamentos são bloqueados no app. | Provedor, credenciais e modo do beta: **DESCONHECIDO**. O dono confirma que a compra do Passe funciona no beta. |
| CEP/geocodificação | Há consulta de CEP/geocodificação no backend. | Provedor disponível no ambiente, precisão e cobertura: **DESCONHECIDO**. Mapa/rota de navegação não devem ser prometidos. |
| Push | App tem suporte a notificações e central interna. | Entrega push confiável com app fechado: **DESCONHECIDO**; não foi comprovada ponta a ponta. |
| Armazenamento de mídia | O código contempla imagens de quadras/avatar e revisão conforme os fluxos correspondentes. | Serviço, bucket e disponibilidade do ambiente: **DESCONHECIDO**. |

## Processos e operação

Existem scripts para formar partidas, avançar partidas e reservas, finalizar resultados, processar repasses, temporadas, notificações e outras tarefas. No repositório há agendamentos para envio/limpeza de e-mail e keepalive, mas não um agendador versionado para o ciclo central de matchmaking, partidas, reservas, resultados e financeiro.

Isso não prova que os processos estejam parados: cron externo, comandos manuais e execução no beta são **DESCONHECIDOS**. Não presumir que um prazo, pareamento, push ou repasse acontecerá sozinho sem confirmação operacional.

## Referências técnicas curtas

Configuração e conexão: `backend/app/core/config.py`; módulos de dados: `backend/app/modules/`; API mobile: `mobile/src/api/`; painel: `web/src/`; scripts: `backend/scripts/`; agendamentos versionados: `.github/workflows/`.
