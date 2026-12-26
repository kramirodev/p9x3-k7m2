# Documentação atual do JOGA

**Atualizada em:** 26/12/2026
**Versão mobile registrada no código:** 1.0.5

Esta é a documentação atual do JOGA. A fonte de verdade para o estado do produto é o app implementado e o comportamento real quando verificável. A documentação antiga em `docs/` é histórica e está sendo corrigida; em caso de conflito, use esta série para entender o que está utilizável hoje, sem apagar o registro antigo.

Não tivemos acesso ao ambiente do beta durante esta revisão. Onde a configuração ou execução fora do repositório não pôde ser confirmada, está marcado **DESCONHECIDO**. O dono confirmou que o Passe de Elite funciona no beta e que os demais pagamentos ficam bloqueados de propósito.

**Regra de quadra pública:** pública é grátis por definição; o horário de funcionamento determina quando pode ser usada. Explorar serve para descobrir/localizar quadras e consultar horários, não para reservar uma quadra pública. O cadastro/publicação ainda precisa aceitar preço zero e a vitrine precisa exibir os horários.

## Leia por assunto

1. [Estado atual do app](ESTADO_ATUAL_DO_APP.md) — visão das áreas e seus limites.
2. [Jornadas do usuário](JORNADAS_DO_USUARIO.md) — o que a pessoa percorre e onde para.
3. [Regras e decisões](REGRAS_E_DECISOES.md) — regras efetivas, incluindo pagamentos, quadras e passe.
4. [Arquitetura simples](ARQUITETURA_SIMPLES.md) — app, painel, API, dados, integrações e rotinas.
5. [Contradições e pendências antigas](CONTRADICOES_E_PENDENCIAS_DOCS_ANTIGOS.md) — documentos a corrigir depois, sem reescrevê-los nesta tarefa.

## Como ler os status

- **Funcionando:** há caminho utilizável no app/código; não significa que todos os ambientes externos foram testados.
- **Bloqueado de propósito:** o app impede o uso nesta fase beta; não é autorização para liberar.
- **Em breve:** não há jornada utilizável completa no app, ou a tela/etapa está oculta.
- **Em revisão:** há divergência entre tela e implementação, ou a operação depende de ambiente/rotina não verificado.

Esta série descreve o estado, não aprova mudanças de produto, configuração, banco de dados ou operação.
