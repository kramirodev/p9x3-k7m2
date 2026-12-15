import assert from 'node:assert/strict';
import test from 'node:test';

import {
  isRewardLevel,
  levelUpSignal,
  missionCeremonyAnnouncement,
  missionDescription,
  missionSignals,
  missionTitle,
  nextTrackReward,
  pruneMissionEvents,
  rewardClaimPayload,
  seedMissionCodes,
} from './progression.ts';

test('progressão: primeira leitura semeia sem celebrar', () => {
  assert.equal(levelUpSignal(null, 23), null);
});

test('progressão: nível maior devolve o intervalo real, nunca uma festa por nível', () => {
  assert.deepEqual(levelUpSignal(23, 24), { from: 23, to: 24 });
  assert.deepEqual(levelUpSignal(23, 26), { from: 23, to: 26 });
});

test('progressão: mesmo nível, nível zero e correção para baixo não geram sinal', () => {
  assert.equal(levelUpSignal(24, 24), null);
  assert.equal(levelUpSignal(24, 0), null);
  assert.equal(levelUpSignal(24, 23), null);
});

test('progressão: nível 0 é real e 0 → 1 é a primeira subida', () => {
  // Conta nova nasce no nível 0; o primeiro XP abre o nível 1 e merece sinal.
  assert.deepEqual(levelUpSignal(0, 1), { from: 0, to: 1 });
  // Semeia na primeira leitura, como qualquer outro nível.
  assert.equal(levelUpSignal(null, 0), null);
});

test('missões: títulos dos três códigos atuais e fallback seguro sem código cru', () => {
  assert.equal(missionTitle('play_two'), 'Jogue 2 partidas na semana');
  assert.equal(missionTitle('on_time_checkin'), 'Faça check-in no horário em 1 partida');
  assert.equal(
    missionTitle('explore'),
    'Conheça uma quadra nova ou jogue 1 partida casual em outro esporte',
  );
  assert.equal(missionDescription('explore'), 'Escolha uma das duas');
  assert.equal(missionDescription('play_two'), null);
  assert.equal(missionDescription('on_time_checkin'), null);
  // Cache antigo e código desconhecido não vazam texto seco nem código cru.
  assert.equal(missionTitle('play_one'), 'Missão da semana');
  assert.equal(missionTitle('new_venue'), 'Missão da semana');
  assert.equal(missionTitle('desconhecido'), 'Missão da semana');
  assert.equal(missionDescription('desconhecido'), null);
});

test('missões: anúncio acessível traz nome completo e XP', () => {
  assert.equal(
    missionCeremonyAnnouncement('play_two', 40),
    'Missão concluída: Jogue 2 partidas na semana. +40 XP.',
  );
  assert.equal(
    missionCeremonyAnnouncement('explore', 40),
    'Missão concluída: Conheça uma quadra nova ou jogue 1 partida casual em outro esporte. +40 XP.',
  );
});

const week = [
  { code: 'play_two', xp_reward: 40 },
  { code: 'on_time_checkin', xp_reward: 40 },
  { code: 'explore', xp_reward: 40 },
];

const withCompleted = (completed) =>
  week.map((mission) => ({ ...mission, completed: completed.includes(mission.code) }));

test('progressão: missão já concluída na primeira leitura não celebra', () => {
  const seen = seedMissionCodes(withCompleted(['play_two', 'explore']));
  const result = missionSignals(seen, withCompleted(['play_two', 'explore']));
  assert.deepEqual(result.events, []);
  assert.equal(result.seen.has('play_two'), true);
  assert.equal(result.seen.has('explore'), true);
  assert.equal(result.seen.has('on_time_checkin'), false);
});

test('progressão: missão que passa a concluída celebra uma vez e não repete', () => {
  const first = missionSignals(seedMissionCodes(withCompleted([])), withCompleted(['play_two']));
  assert.deepEqual(first.events, [{ code: 'play_two', xp: 40 }]);

  const again = missionSignals(first.seen, withCompleted(['play_two']));
  assert.deepEqual(again.events, []);
});

test('progressão: 2–3 missões concluindo juntas saem na ordem do servidor e não repetem', () => {
  const seed = seedMissionCodes(withCompleted([]));
  const pair = missionSignals(seed, withCompleted(['play_two', 'explore']));
  assert.deepEqual(pair.events, [
    { code: 'play_two', xp: 40 },
    { code: 'explore', xp: 40 },
  ]);
  const again = missionSignals(pair.seen, withCompleted(['play_two', 'explore']));
  assert.deepEqual(again.events, []);

  const trio = missionSignals(
    seedMissionCodes(withCompleted([])),
    withCompleted(['play_two', 'on_time_checkin', 'explore']),
  );
  assert.deepEqual(trio.events, [
    { code: 'play_two', xp: 40 },
    { code: 'on_time_checkin', xp: 40 },
    { code: 'explore', xp: 40 },
  ]);
});

test('progressão: reset semanal libera a mesma missão para a semana seguinte', () => {
  const seen = new Set(['play_two']);
  const reset = missionSignals(seen, withCompleted([]));
  assert.equal(reset.seen.has('play_two'), false);

  const nextWeek = missionSignals(reset.seen, withCompleted(['play_two']));
  assert.deepEqual(nextWeek.events, [{ code: 'play_two', xp: 40 }]);
});

test('progressão: fila pendente descarta evento que o reset semanal desfez', () => {
  const pending = [
    { id: 1, code: 'play_two', xp: 40 },
    { id: 2, code: 'explore', xp: 40 },
  ];
  assert.deepEqual(pruneMissionEvents(pending, withCompleted(['explore'])), [
    { id: 2, code: 'explore', xp: 40 },
  ]);
  const valid = pruneMissionEvents(pending, withCompleted(['play_two', 'explore']));
  assert.equal(valid.length, 2);
});

test('progressão: payload do resgate usa o TrackLevel e cobre item ausente', () => {
  const payload = rewardClaimPayload(
    {
      level: 12,
      xp_required: 1200,
      item_code: 'emote_chat',
      item_name: 'Emote de chat',
      free_tickets: 2,
      track: 'free',
      claimed: true,
      available: false,
    },
    { level: 12, itemName: 'Recompensa', track: 'free' },
  );
  assert.deepEqual(payload, {
    level: 12,
    itemName: 'Emote de chat',
    itemCode: 'emote_chat',
    track: 'free',
    freeTickets: 2,
  });
});

test('progressão: payload cai no nome já conhecido e zera ingressos negativos', () => {
  const payload = rewardClaimPayload(
    {
      level: 4,
      xp_required: 400,
      item_code: null,
      item_name: null,
      free_tickets: -1,
      track: '',
      claimed: true,
      available: false,
    },
    { level: 4, itemName: 'Acessório de personagem', track: 'pass' },
  );
  assert.equal(payload.itemName, 'Acessório de personagem');
  assert.equal(payload.itemCode, null);
  assert.equal(payload.track, 'pass');
  assert.equal(payload.freeTickets, 0);
});

function rewardRow(overrides = {}) {
  return {
    level: 1,
    xp_required: 150,
    item_name: null,
    free_tickets: 0,
    track: 'free',
    claimed: false,
    available: false,
    ...overrides,
  };
}

test('recompensa: XP puro é checkpoint, não recompensa', () => {
  assert.equal(isRewardLevel(rewardRow({ level: 1 })), false);
  assert.equal(isRewardLevel(rewardRow({ level: 4, item_name: 'Emote Joinha' })), true);
  assert.equal(isRewardLevel(rewardRow({ level: 5, free_tickets: 1 })), true);
  assert.equal(isRewardLevel(rewardRow({ level: 6, item_name: '   ' })), false);
});

test('recompensa: pula checkpoints e devolve a próxima recompensa real bloqueada', () => {
  const next = nextTrackReward(
    [
      rewardRow({ level: 1 }),
      rewardRow({ level: 2 }),
      rewardRow({ level: 3 }),
      rewardRow({ level: 4, xp_required: 600, item_name: 'Emote Joinha' }),
      rewardRow({ level: 5, xp_required: 750, free_tickets: 1 }),
    ],
    0,
  );
  assert.deepEqual(next, {
    level: 4,
    itemName: 'Emote Joinha',
    freeTickets: 0,
    track: 'free',
    xpRequired: 600,
    missingXp: 600,
    available: false,
  });
});

test('recompensa: liberada quando o XP alcança o nível e o servidor marca available', () => {
  const next = nextTrackReward(
    [
      rewardRow({ level: 4, xp_required: 600, item_name: 'Emote Joinha', available: true }),
      rewardRow({ level: 5, xp_required: 750, free_tickets: 1 }),
    ],
    640,
  );
  assert.equal(next?.level, 4);
  assert.equal(next?.missingXp, 0);
  assert.equal(next?.available, true);
});

test('recompensa: XP do servidor já alcançado libera mesmo com flag em cache', () => {
  const next = nextTrackReward(
    [rewardRow({ level: 4, xp_required: 600, item_name: 'Emote Joinha', available: false })],
    640,
  );
  assert.equal(next?.available, true);
  assert.equal(next?.missingXp, 0);
});

test('recompensa: sem recompensa pendente devolve null', () => {
  assert.equal(
    nextTrackReward(
      [
        rewardRow({ level: 4, item_name: 'Emote', claimed: true }),
        rewardRow({ level: 5, free_tickets: 1, claimed: true }),
      ],
      4500,
    ),
    null,
  );
});
