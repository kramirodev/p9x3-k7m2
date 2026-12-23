import assert from 'node:assert/strict';
import test from 'node:test';

import {
  AVATAR_PERSON_GLYPH_RATIO,
  AVATAR_PERSON_VIEWBOX,
  avatarPersonIconLayout,
  EMBLEM_AVATAR_CENTER_Y_RATIO,
  EMBLEM_AVATAR_GEOMETRY,
  EMBLEM_AVATAR_RATIO,
  emblemAvatarLayout,
} from './emblemGeometry.ts';

// Maior círculo inscrito no vão transparente de cada WebP 1024×1024 medido no
// canal alfa (alpha <= 16 conta como transparente).
const EMBLEM_HOLES = {
  iniciado: { diameter: 410.8, centerY: 535.5 },
  competidor: { diameter: 410.5, centerY: 535.25 },
  campeao: { diameter: 412.5, centerY: 534.25 },
  coroado: { diameter: 405.9, centerY: 538.0 },
  lenda: { diameter: 404.5, centerY: 538.25 },
  'em-colocacao': { diameter: 448.9, centerY: 513.75 },
};

test('cada elo tem razão e centro do vão medidos com folga para a moldura', () => {
  assert.deepEqual(Object.keys(EMBLEM_AVATAR_GEOMETRY).sort(), Object.keys(EMBLEM_HOLES).sort());
  for (const [key, hole] of Object.entries(EMBLEM_HOLES)) {
    const geometry = EMBLEM_AVATAR_GEOMETRY[key];
    const holeRatio = hole.diameter / 1024;
    assert.ok(geometry.ratio < holeRatio, `${key}: avatar maior que o vão`);
    // Pelo menos ~5 px (na arte 1024) de folga no diâmetro.
    assert.ok(holeRatio - geometry.ratio >= 0.005, `${key}: sem respiro para a moldura`);
    // Preenche o vão de verdade (o valor antigo 0,37 ficava pequeno demais).
    assert.ok(geometry.ratio >= 0.389, `${key}: avatar pequeno no vão`);
    assert.ok(
      Math.abs(geometry.centerY - hole.centerY / 1024) < 0.001,
      `${key}: centro fora do vão`,
    );
  }
  // em-colocacao é aberto no topo: vão maior e centro mais alto que os fechados.
  assert.ok(EMBLEM_AVATAR_GEOMETRY['em-colocacao'].ratio > 0.42);
  assert.ok(EMBLEM_AVATAR_GEOMETRY['em-colocacao'].centerY < 0.51);
});

test('avatar preenche o vão de cada emblema sem cobrir a moldura e fica centralizado', () => {
  for (const [key, hole] of Object.entries(EMBLEM_HOLES)) {
    const geometry = EMBLEM_AVATAR_GEOMETRY[key];
    const holeRatio = hole.diameter / 1024;
    for (const size of [12, 18, 24, 30, 36, 48, 64, 72, 90, 96, 112, 128]) {
      const layout = emblemAvatarLayout(size, key);
      assert.equal(layout.inner, Math.floor(size * geometry.ratio));
      assert.ok(layout.inner >= 1);
      // Centro horizontal no meio da caixa e vertical no centro do vão.
      assert.ok(Math.abs(layout.left * 2 + layout.inner - size) < 1e-9);
      assert.ok(Math.abs(layout.top + layout.inner / 2 - size * geometry.centerY) < 1e-9);
      assert.ok(layout.top >= 0 && layout.top + layout.inner <= size);
      assert.ok(layout.left >= 0 && layout.left + layout.inner <= size);
      // Círculo contido no maior círculo do vão com folga radial >= 2 px (arte 1024).
      const centerY = (layout.top + layout.inner / 2) / size;
      const radius = layout.inner / size / 2;
      const clearance = hole.diameter / 2048 - radius - Math.abs(centerY - hole.centerY / 1024);
      assert.ok(clearance >= 2 / 1024, `${key}@${size}: folga ${clearance}`);
    }
    for (const size of [24, 36, 48, 90, 112]) {
      const layout = emblemAvatarLayout(size, key);
      assert.ok(
        layout.inner / size >= holeRatio - 0.06,
        `${key}@${size}: avatar não preenche o vão (${layout.inner / size})`,
      );
    }
  }
});

test('fallback sem elo usa a menor razão e cabe nos 6 vãos', () => {
  const layout = emblemAvatarLayout(112);
  assert.equal(layout.inner, Math.floor(112 * EMBLEM_AVATAR_RATIO));
  assert.ok(Math.abs(layout.top + layout.inner / 2 - 112 * EMBLEM_AVATAR_CENTER_Y_RATIO) < 1e-9);
  for (const [key, hole] of Object.entries(EMBLEM_HOLES)) {
    const clearance =
      hole.diameter / 2048 -
      layout.inner / 112 / 2 -
      Math.abs(EMBLEM_AVATAR_CENTER_Y_RATIO - hole.centerY / 1024);
    assert.ok(clearance > 0, `${key}: fallback cobre a moldura`);
  }
});

test('geometria do emblema tolera tamanho inválido e chave desconhecida', () => {
  // O piso evita o círculo crescer e encostar na moldura em tamanhos pequenos.
  assert.equal(emblemAvatarLayout(12, 'iniciado').inner, 4);
  assert.deepEqual(emblemAvatarLayout(0), emblemAvatarLayout(36));
  assert.deepEqual(emblemAvatarLayout(Number.NaN), emblemAvatarLayout(36));
  assert.deepEqual(emblemAvatarLayout(48, 'inexistente'), emblemAvatarLayout(48));
  assert.deepEqual(emblemAvatarLayout(48, 'toString'), emblemAvatarLayout(48));
  assert.deepEqual(emblemAvatarLayout(48, null), emblemAvatarLayout(48));
});

test('ícone padrão de pessoa preenche 65-75% do disco e fica centralizado', () => {
  assert.equal(AVATAR_PERSON_GLYPH_RATIO, 0.7);
  for (let disc = 8; disc <= 120; disc += 1) {
    const layout = avatarPersonIconLayout(disc);
    const glyphHeight = (18.5 / AVATAR_PERSON_VIEWBOX) * layout.size;
    const glyphWidth = (18 / AVATAR_PERSON_VIEWBOX) * layout.size;
    const heightRatio = glyphHeight / disc;
    const widthRatio = glyphWidth / disc;
    assert.ok(layout.size >= 1 && layout.size < disc, `disco ${disc}: caixa ${layout.size}`);
    assert.ok(
      heightRatio >= 0.65 && heightRatio <= 0.75,
      `disco ${disc}: altura ${heightRatio.toFixed(3)}`,
    );
    assert.ok(
      widthRatio >= 0.65 && widthRatio <= 0.75,
      `disco ${disc}: largura ${widthRatio.toFixed(3)}`,
    );
    // O centro visual do traço (12; 12,75 no viewBox) cai no centro do disco.
    const visualOffset = layout.size * (12.75 / AVATAR_PERSON_VIEWBOX - 0.5) + layout.offsetY;
    assert.ok(Math.abs(visualOffset) < 1e-9, `disco ${disc}: desalinhado ${visualOffset}`);
    assert.ok(layout.offsetY < 0, `disco ${disc}: deveria subir o desenho`);
    // Folga nas bordas: 70% do disco deixa 15% de margem em cada lado.
    assert.ok((disc - glyphHeight) / 2 >= disc * 0.12);
  }
  // Mesma proporção no avatar padrão sem emblema (moldura legada de padding 2+).
  for (const size of [24, 36, 48, 90, 112]) {
    const padding = Math.max(2, Math.round(size * 0.045));
    const disc = size - padding * 2;
    const layout = avatarPersonIconLayout(disc);
    const heightRatio = ((18.5 / AVATAR_PERSON_VIEWBOX) * layout.size) / disc;
    assert.ok(heightRatio >= 0.65 && heightRatio <= 0.75, `avatar ${size}: ${heightRatio}`);
  }
});

test('ícone de pessoa tolera disco inválido e nunca estoura o disco', () => {
  assert.deepEqual(avatarPersonIconLayout(0), avatarPersonIconLayout(1));
  assert.deepEqual(avatarPersonIconLayout(Number.NaN), avatarPersonIconLayout(1));
  assert.deepEqual(avatarPersonIconLayout(31), avatarPersonIconLayout(31, 2));
  for (let disc = 1; disc <= 7; disc += 1) {
    const { size } = avatarPersonIconLayout(disc);
    const glyphHeight = (18.5 / AVATAR_PERSON_VIEWBOX) * size;
    assert.ok(size >= 1 && size <= disc);
    assert.ok(glyphHeight < disc, `disco ${disc}: ícone estoura`);
    assert.ok(glyphHeight <= Math.max(1, disc * 0.75) + 1e-9, `disco ${disc}: passa de 75%`);
  }
});
