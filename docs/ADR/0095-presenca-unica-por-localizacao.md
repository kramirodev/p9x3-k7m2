# ADR 0095 — Presença única por localização entre partida e reserva

- **Status:** Decisão do dono registrada na issue #378 (Q-163); implementação no código com testes; validação em aparelho/Expo Go pendente.
- **Data:** 2026-12-26
- **Decisores:** responsável pelo produto e equipe técnica.
- **Relaciona:** ADR 0039 (cancelamento, substituição, presença e ausência), ADR 0040 (repasse no horário da partida), ADR 0041 (Trust Factor), ADR 0043 (temporada e XP), ADR 0081 (lobby fechado), `docs/atual/`.

## Contexto

Havia duas confirmações independentes de presença: o botão de check-in da partida (sem localização) e a confirmação da reserva (GPS ou recepção da quadra, fechada em T-30m). Apenas o lobby fechado sincronizava os dois lados; na partida de matchmaking um registro podia dizer presente e o outro ausente, afetando Trust, XP, no-show, resultado/OP e repasse. No lobby fechado não há substituto e todos precisavam confirmar para iniciar.

## Decisão

1. **Presença = localização.** Só conta presença a confirmação no local validada no servidor: GPS/geofence dentro do raio e da precisão configurados, ou o caminho alternativo combinado da recepção da quadra (`VENUE`, gestão de reservas da organização). Um check-in sem localização não confirma presença.
2. **Um único registro coerente.** Quando existe reserva vinculada (lobby fechado ou lobby de matchmaking com reserva), a presença canônica é a da reserva (`BookingParticipant`) e o participante da partida (`MatchParticipant`) é espelhado: presente vira `PRESENT`/`checked_in`; ausência fechada vira `NO_SHOW`/`no_show`. Sem reserva vinculada (por exemplo, quadra pública), o participante da partida é o registro canônico validado pelo mesmo fluxo.
3. **Consequências pelas regras existentes.** Presente libera elegibilidade de resultado/voto, XP/missões e recuperação de Trust conforme os ganchos já existentes. Ausência no fechamento em T-30m aplica Trust `no_show` uma única vez, abre a vaga paga/substituição quando aplicável e não gera reembolso, conforme ADR 0039. O repasse continua pela ADR 0040 (liberação no horário da reserva, independentemente do comparecimento); nenhuma regra nova de repasse é criada.
4. **Divergência histórica.** Com reserva vinculada, a reserva prevalece: um `checked_in` antigo sem localização não sobrevive ao fechamento; `PRESENT` na reserva sincroniza `checked_in`; `NO_SHOW` sincroniza `no_show`.
5. **Lobby fechado.** Vale a mesma confirmação por localização e a mesma regra de ausência combinada, sem substituto de fila. A reserva paga permanece `CONFIRMED` (e o repasse segue a ADR 0040) mesmo quando a partida não pode iniciar ou é encerrada por ausência; uma segunda confirmação esquecida não cancela a reserva.
6. **Contrato.** `POST /api/v1/matches/{id}/check-in` passa a exigir corpo de presença (`method` `GPS`/`VENUE`, coordenadas e precisão no GPS; `target_user_id` opcional para a recepção). Sem corpo responde `409 coordinates_required`. `POST /api/v1/bookings/{id}/presence` mantém o contrato existente e sincroniza a partida vinculada.

## Consequências

- O app mobile confirma presença buscando localização no fluxo da partida e no fluxo da reserva; GPS fora do raio/precisão fica `UNVERIFIED` e não marca presença, oferecendo nova tentativa ou recepção da quadra.
- Não há nova tabela ou migração: o registro canônico usa as colunas de presença já existentes e o espelhamento é transacional.
- O no-show passa a aplicar Trust também para partida sem reserva vinculada, uma vez por partida/usuário.
- Validação em aparelho/Expo Go permanece manual.
