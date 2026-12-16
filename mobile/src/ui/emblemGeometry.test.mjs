import assert from 'node:assert/strict';
import test from 'node:test';

import { EMBLEM_AVATAR_RATIO, emblemAvatarLayout } from './emblemGeometry.ts';

test('avatar fica contido no vão central do emblema e centralizado na horizontal', () => {
  const layout = emblemAvatarLayout(112);
  assert.equal(layout.inner, Math.round(112 * EMBLEM_AVATAR_RATIO));
  assert.ok(Math.abs(layout.left * 2 + layout.inner - 112) <= 1);
  // Centro um pouco abaixo do meio (vão dos emblemas tem coroa/placa no topo).
  assert.ok(layout.top + layout.inner / 2 > 112 / 2);
  assert.ok(layout.top >= 0);
  assert.ok(layout.top + layout.inner <= 112);
  // Diâmetro cabe na altura útil do vão (~39,4% da caixa).
  assert.ok(layout.inner <= 112 * 0.394);
});

test('geometria escala com o tamanho e tolera valor inválido', () => {
  assert.equal(emblemAvatarLayout(48).inner, Math.round(48 * EMBLEM_AVATAR_RATIO));
  assert.equal(emblemAvatarLayout(36).inner, Math.round(36 * EMBLEM_AVATAR_RATIO));
  assert.deepEqual(emblemAvatarLayout(0), emblemAvatarLayout(36));
  assert.deepEqual(emblemAvatarLayout(Number.NaN), emblemAvatarLayout(36));
});
