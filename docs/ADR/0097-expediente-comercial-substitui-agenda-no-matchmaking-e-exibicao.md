# ADR 0097 — Expediente comercial substitui a agenda da quadra no matchmaking e na exibição

- **Status:** decisão do dono registrada na issue #412 (Q-177/comentário de 27/12/2026); implementação no código desta branch com testes de backend e mobile; validação em aparelho/Expo Go pendente.
- **Data:** 2026-12-27
- **Decisores:** responsável pelo produto e equipe técnica.
- **Relaciona:** Q-169/#391, Q-177/#412, ADR 0055, `docs/atual/`.

## Contexto

A Q-169 passou a exibir o expediente comercial do local como “Horário de funcionamento” quando cadastrado, com fallback para a agenda semanal da quadra. No entanto, o matchmaking ainda exigia que a janela coubesse na interseção entre o expediente do local e a agenda da quadra. Com local 08h–22h e quadra 09h–18h, o app mostrava 08h–22h enquanto o matchmaking só aceitava 09h–18h. A exibição de `next_slots` também recortava a agenda pelo expediente.

## Decisão

1. Quando o local tem expediente comercial cadastrado, o horário do local é a regra de abertura/fechamento para disponibilidade, tanto no matchmaking quanto na exibição (“Horário de funcionamento” e `next_slots`). A agenda semanal da quadra é ignorada para disponibilidade.
2. Sem expediente comercial cadastrado, o fallback é a agenda semanal da quadra, como antes.
3. Para quadra particular, preço e faixa continuam vindo da agenda/preço do espaço quando existir. O expediente do local define a janela de disponibilidade, não o preço/faixa; a seleção da faixa usa a linha que cobre a janela ou, fora dela, a faixa vigente no início do dia (ou a primeira do dia).
4. Quadra pública continua com preço zero por definição (ADR 0055), mesmo quando a janela vem do expediente do local.
5. A exibição no app continua única sob “Horário de funcionamento”, consumindo o campo `hours` efetivo enviado pelo servidor; não há recálculo local de interseção.

## Consequências

- O matchmaking aceita janelas dentro do expediente do local mesmo quando a agenda da quadra é mais estreita ou não tem interseção; a exibição usa a mesma janela.
- O preço/faixa de quadra particular não é perdido quando a janela do expediente está fora da agenda: usa a linha de preço/faixa do espaço conforme a regra acima.
- Janelas que cruzam a meia-noite continuam fora do recorte diário atual (comportamento pré-existente); uma futura regra de virada de dia exigirá decisão própria.
- A validação em aparelho/Expo Go e a publicação do novo APK continuam sob responsabilidade da coordenação/dono; este worker não fez commit, push, deploy nem PR.
