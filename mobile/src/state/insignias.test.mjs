import assert from 'node:assert/strict';
import test from 'node:test';

import {
  applyEquippedSlot,
  applyUnequippedSlot,
  earnedInsigniaCount,
  equipableBadgeId,
  equipBadgeErrorCopy,
  insigniaArtKey,
  insigniaSlots,
  normalizeInsigniaKey,
  unequipBadgeErrorCopy,
} from './insignias.ts';
import {
  INSIGNIA_ART_KEYS,
  INSIGNIA_OPTICAL_SCALE,
  INSIGNIA_OPTICAL_TARGET_HEIGHT,
  INSIGNIA_VISUAL_HEIGHT,
  insigniaArtLayout,
  insigniaOpticalScale,
} from '../ui/insigniaGeometry.ts';

const insignia = (overrides = {}) => ({
  code: 'trono',
  name: 'Trono',
  description: 'descrição do servidor',
  criteria: 'critério do servidor',
  art_ref: 'insignias/trono',
  earned: true,
  season_code: '2026-Q4',
  equipped_slot: null,
  awarded_at: '2026-12-07T20:00:00Z',
  badge_id: 'b1',
  ...overrides,
});

test('insígnias: art_ref do servidor aponta para a arte local', () => {
  assert.equal(insigniaArtKey('insignias/trono'), 'trono');
  assert.equal(insigniaArtKey('insignias/cacador-de-gigantes'), 'cacador-de-gigantes');
  assert.equal(insigniaArtKey('insignias/o-honrado'), 'o-honrado');
  assert.equal(insigniaArtKey('https://cdn.example/insignias/trono.png'), null);
  assert.equal(insigniaArtKey(''), null);
  assert.equal(normalizeInsigniaKey('Caçador de Gigantes'), 'cacador-de-gigantes');
});

test('insígnias: badge_id do próprio item é o id de equipar; sem id não equipa', () => {
  assert.equal(equipableBadgeId(insignia()), 'b1');
  assert.equal(equipableBadgeId(insignia({ badge_id: '  uuid-2  ' })), 'uuid-2');
  assert.equal(equipableBadgeId(insignia({ badge_id: null })), null);
  assert.equal(equipableBadgeId(insignia({ badge_id: '' })), null);
  assert.equal(equipableBadgeId(insignia({ earned: false, badge_id: 'b1' })), null);
  assert.equal(equipableBadgeId(null), null);
});

test('insígnias: espaços seguem o slot devolvido pelo servidor', () => {
  const items = [
    insignia({ code: 'trono', equipped_slot: 2 }),
    insignia({ code: 'coringa', equipped_slot: null }),
    insignia({ code: 'fundador', equipped_slot: 3 }),
  ];
  const slots = insigniaSlots(items);
  assert.equal(slots.length, 3);
  assert.equal(slots[0], null);
  assert.equal(slots[1]?.code, 'trono');
  assert.equal(slots[2]?.code, 'fundador');
});

test('insígnias: equipar no slot limpa quem ocupava o mesmo espaço', () => {
  const items = [
    insignia({ code: 'trono', equipped_slot: 1 }),
    insignia({ code: 'coringa', equipped_slot: null }),
  ];
  const next = applyEquippedSlot(items, 'coringa', 1);
  assert.equal(next.find((item) => item.code === 'trono')?.equipped_slot, null);
  assert.equal(next.find((item) => item.code === 'coringa')?.equipped_slot, 1);
  assert.equal(applyEquippedSlot(items, 'coringa', 9), items);
  assert.equal(applyEquippedSlot(items, 'desconhecida', 1), items);
  assert.equal(earnedInsigniaCount(items), 2);
});

test('insígnias: erro de equipar tem copy clara sem código técnico', () => {
  const slot = equipBadgeErrorCopy('slot_invalid', 409);
  assert.match(slot, /espaço/i);
  assert.doesNotMatch(slot, /slot_invalid/);
  assert.match(equipBadgeErrorCopy('badge_not_owned', 404), /conquista/i);
  assert.match(equipBadgeErrorCopy('unauthorized', 401), /sessão/i);
  assert.match(equipBadgeErrorCopy('', 500), /Tente de novo/);
});

test('insígnias: remover do espaço limpa só aquele slot', () => {
  const items = [
    insignia({ code: 'trono', equipped_slot: 1 }),
    insignia({ code: 'coringa', equipped_slot: 2 }),
    insignia({ code: 'fundador', equipped_slot: null }),
  ];
  const next = applyUnequippedSlot(items, 1);
  assert.equal(next.find((item) => item.code === 'trono')?.equipped_slot, null);
  assert.equal(next.find((item) => item.code === 'coringa')?.equipped_slot, 2);
  assert.equal(next.find((item) => item.code === 'fundador')?.equipped_slot, null);
  // Espaço vazio ou fora de 1..3: nada muda e a referência é preservada.
  assert.equal(applyUnequippedSlot(items, 3), items);
  assert.equal(applyUnequippedSlot(items, 9), items);
});

test('insígnias: erro de remover tem copy humana e mantém o estado', () => {
  const notFound = unequipBadgeErrorCopy('slot_not_found', 404);
  assert.match(notFound, /espaço/i);
  assert.doesNotMatch(notFound, /slot_not_found/);
  const offline = unequipBadgeErrorCopy('network_unavailable', 0);
  assert.match(offline, /conexão/i);
  assert.match(offline, /continua no espaço/i);
  assert.match(unequipBadgeErrorCopy('unauthorized', 401), /sessão/i);
  assert.match(unequipBadgeErrorCopy('', 500), /Tente de novo/);
});

test('insígnias: toda arte conhecida tem ajuste óptico e altura visual uniforme', () => {
  for (const key of INSIGNIA_ART_KEYS) {
    const scale = INSIGNIA_OPTICAL_SCALE[key];
    assert.ok(Number.isFinite(scale) && scale > 0, key);
    const visual = scale * INSIGNIA_VISUAL_HEIGHT[key];
    assert.ok(Math.abs(visual - INSIGNIA_OPTICAL_TARGET_HEIGHT) < 1e-9, key);
    assert.equal(insigniaOpticalScale(key), scale);
  }
  assert.equal(insigniaOpticalScale('code-desconhecido'), 1);
  assert.equal(insigniaOpticalScale(null), 1);
});

test('insígnias: o box é o mesmo para todos os códigos e a arte só é ajustada por dentro', () => {
  for (const size of [24, 40, 72, 76, 96]) {
    const layouts = INSIGNIA_ART_KEYS.map((key) => ({ key, ...insigniaArtLayout(key, size) }));
    for (const { key, box, art } of layouts) {
      assert.equal(box, size, key);
      assert.ok(Math.abs(art - size * INSIGNIA_OPTICAL_SCALE[key]) <= 0.5, key);
    }
    const visuallySmall = layouts.map(({ key, art }) => ({
      key,
      height: art * INSIGNIA_VISUAL_HEIGHT[key],
    }));
    const min = Math.min(...visuallySmall.map((item) => item.height));
    const max = Math.max(...visuallySmall.map((item) => item.height));
    assert.ok(max - min <= 1, size + ': ' + (max - min));
  }
  // Os três do perfil: Honrado diminui, Fundador cresce, Caçador fica.
  const at76 = Object.fromEntries(
    INSIGNIA_ART_KEYS.map((key) => [key, insigniaArtLayout(key, 76).art]),
  );
  assert.ok(at76['o-honrado'] < at76['cacador-de-gigantes']);
  assert.ok(at76.fundador > at76['cacador-de-gigantes']);
  assert.equal(insigniaArtLayout('o-honrado', 76).box, insigniaArtLayout('fundador', 76).box);
  assert.deepEqual(insigniaArtLayout('fundador', 0), { box: 24, art: 26 });
});
