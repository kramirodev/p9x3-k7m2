import assert from 'node:assert/strict';
import test from 'node:test';

import {
  AVATAR_PERSON_GLYPH_RATIO,
  AVATAR_PERSON_VIEWBOX,
  avatarPersonIconLayout,
  EMBLEM_AVATAR_CENTER_X_RATIO,
  EMBLEM_AVATAR_CENTER_Y_RATIO,
  EMBLEM_AVATAR_GEOMETRY,
  EMBLEM_AVATAR_ICON_DIAMETER_RATIO,
  EMBLEM_AVATAR_RATIO,
  emblemAvatarIconLayout,
  emblemAvatarLayout,
} from './emblemGeometry.ts';

// Medidas no alfa (alpha <= 16 transparente) dos WebPs 1024×1024:
// - center: centro do vão/da cavidade em px;
// - coverRadius: maior distância do centro a um pixel transparente do vão
//   fechado (o disco precisa cobrir todo esse raio);
// - leakRadius: menor distância do centro a um pixel transparente externo
//   (o disco não pode alcançar esse raio para não vazar para fora);
// - maxSafeRadius (em-colocacao): maior raio que fica dentro da silhueta
//   externa da arte, medido na largura opaca de cada linha.
// iconDiameter/iconCenterY: diâmetro visível do vermelho (altura do vão nos
// fechados; largura no em-colocacao aberto) e centro vertical do vermelho.
const EMBLEM_HOLES = {
  iniciado: {
    center: [511.5, 535.5],
    coverRadius: 246.55,
    leakRadius: 296.3,
    iconDiameter: 410,
    iconCenterY: 535.5,
  },
  competidor: {
    center: [511.5, 535.5],
    coverRadius: 246.44,
    leakRadius: 296.9,
    iconDiameter: 410,
    iconCenterY: 535.5,
  },
  campeao: {
    center: [511.5, 534.5],
    coverRadius: 246.47,
    leakRadius: 297.6,
    iconDiameter: 412,
    iconCenterY: 534.5,
  },
  coroado: {
    center: [511.5, 538.0],
    coverRadius: 242.44,
    leakRadius: 299.1,
    iconDiameter: 405,
    iconCenterY: 538.0,
  },
  lenda: {
    center: [511.5, 538.5],
    coverRadius: 242.01,
    leakRadius: 300.6,
    iconDiameter: 404,
    iconCenterY: 538.5,
  },
  'em-colocacao': {
    center: [511.5, 513.75],
    // Menor distância do centro a um transparente fora do vão central (slot da
    // asa em x≈398, y≈272): o disco não pode alcançar esse raio.
    leakFreeRadius: 266.4,
    outerTop: 208,
    iconDiameter: 456,
    iconCenterY: 496.5,
  },
};

test('geometria por elo cobre o vão e fica sob a moldura sem vazar', () => {
  assert.deepEqual(Object.keys(EMBLEM_AVATAR_GEOMETRY).sort(), Object.keys(EMBLEM_HOLES).sort());
  for (const [key, hole] of Object.entries(EMBLEM_HOLES)) {
    const geometry = EMBLEM_AVATAR_GEOMETRY[key];
    assert.ok(Math.abs(geometry.centerX - hole.center[0] / 1024) < 0.0002, key);
    assert.ok(Math.abs(geometry.centerY - hole.center[1] / 1024) < 0.0002, key);
    assert.ok(Math.abs(geometry.iconDiameter - hole.iconDiameter / 1024) < 0.0002, key);
    assert.ok(Math.abs(geometry.iconCenterY - hole.iconCenterY / 1024) < 0.0002, key);
    const radius = (geometry.fill * 1024) / 2;
    if (key === 'em-colocacao') {
      // Aberto no topo: disco sobe o máximo sem tocar os slots transparentes
      // das asas (limite de vazamento), preenchendo o vão circular.
      assert.ok(radius <= hole.leakFreeRadius - 4, `em-colocacao: raio ${radius} vaza`);
      assert.ok(radius >= 255, 'em-colocacao: disco ficou pequeno no vão');
      const top = geometry.centerY * 1024 - radius;
      assert.ok(top >= hole.outerTop, 'em-colocacao: teto acima da silhueta');
      assert.ok(top <= hole.outerTop + 50, `em-colocacao: sobra gap superior (${top})`);
    } else {
      // Fechados: cobre todo o vão com tuck radial >= 12 px na arte 1024 e
      // ainda fica bem longe do transparente externo.
      assert.ok(radius >= hole.coverRadius + 12, `${key}: não cobre o vão`);
      assert.ok(radius <= hole.leakRadius - 12, `${key}: vaza para fora da moldura`);
    }
  }
});

test('layout centraliza no vão medido e não perde tamanho por arredondamento', () => {
  for (const [key, hole] of Object.entries(EMBLEM_HOLES)) {
    const geometry = EMBLEM_AVATAR_GEOMETRY[key];
    for (const size of [12, 18, 24, 30, 36, 48, 64, 72, 90, 96, 112, 128, 180]) {
      const layout = emblemAvatarLayout(size, key);
      assert.ok(layout.inner > 0);
      assert.ok(Math.abs(layout.inner - size * geometry.fill) < 1e-9, `${key}@${size}`);
      assert.ok(Math.abs(layout.left + layout.inner / 2 - size * geometry.centerX) < 1e-9);
      assert.ok(Math.abs(layout.top + layout.inner / 2 - size * geometry.centerY) < 1e-9);
      assert.ok(layout.left >= 0 && layout.top >= 0);
      assert.ok(layout.left + layout.inner <= size);
      assert.ok(layout.top + layout.inner <= size);
      // O raio em px da arte não depende de piso/round: cobre em qualquer tamanho.
      const radius = (layout.inner / size) * 512;
      if (key === 'em-colocacao') {
        assert.ok(radius <= hole.leakFreeRadius - 4, `${key}@${size}: vaza`);
      } else {
        assert.ok(radius >= hole.coverRadius + 12, `${key}@${size}: folga branca`);
        assert.ok(radius <= hole.leakRadius - 12, `${key}@${size}: vaza`);
      }
    }
  }
});

test('fallback sem elo usa lenda e cobre todos os vãos sem vazar', () => {
  const layout = emblemAvatarLayout(112);
  assert.ok(Math.abs(layout.inner - 112 * EMBLEM_AVATAR_RATIO) < 1e-9);
  assert.ok(Math.abs(layout.left + layout.inner / 2 - 112 * EMBLEM_AVATAR_CENTER_X_RATIO) < 1e-9);
  assert.ok(Math.abs(layout.top + layout.inner / 2 - 112 * EMBLEM_AVATAR_CENTER_Y_RATIO) < 1e-9);
  const radius = (EMBLEM_AVATAR_RATIO * 1024) / 2;
  for (const [key, hole] of Object.entries(EMBLEM_HOLES)) {
    if (key === 'em-colocacao') {
      assert.ok(radius < hole.leakFreeRadius, key);
    } else {
      assert.ok(radius > hole.coverRadius, key);
      assert.ok(radius < hole.leakRadius, key);
    }
  }
});

test('geometria do emblema tolera tamanho inválido e chave desconhecida', () => {
  assert.ok(Math.abs(emblemAvatarLayout(12, 'iniciado').inner - 12 * 0.505) < 1e-9);
  assert.deepEqual(emblemAvatarLayout(0), emblemAvatarLayout(36));
  assert.deepEqual(emblemAvatarLayout(Number.NaN), emblemAvatarLayout(36));
  assert.deepEqual(emblemAvatarLayout(48, 'inexistente'), emblemAvatarLayout(48));
  assert.deepEqual(emblemAvatarLayout(48, 'toString'), emblemAvatarLayout(48));
  assert.deepEqual(emblemAvatarLayout(48, null), emblemAvatarLayout(48));
});

test('ícone fica centralizado no vermelho visível e proporcional ao vão', () => {
  for (const [key, hole] of Object.entries(EMBLEM_HOLES)) {
    const geometry = EMBLEM_AVATAR_GEOMETRY[key];
    for (const size of [24, 36, 48, 90, 112]) {
      const icon = emblemAvatarIconLayout(size, key);
      const glyphHeight = (18.5 / AVATAR_PERSON_VIEWBOX) * icon.size;
      const visibleDiameter = size * geometry.iconDiameter;
      const ratio = glyphHeight / visibleDiameter;
      assert.ok(ratio >= 0.65 && ratio <= 0.75, `${key}@${size}: proporção ${ratio}`);
      assert.ok(icon.left >= 0 && icon.top >= 0);
      assert.ok(icon.left + icon.size <= size && icon.top + icon.size <= size);
      // O offsetY cancela o centro visual do viewBox (12,75 -> 12): o centro
      // do desenho cai exatamente em iconCenterX/iconCenterY do elo.
      const intrinsic = icon.size * (12.75 / AVATAR_PERSON_VIEWBOX - 0.5);
      assert.ok(Math.abs(intrinsic + icon.offsetY) < 1e-9);
      assert.ok(Math.abs(icon.left + icon.size / 2 - size * geometry.centerX) < 1e-9);
      assert.ok(Math.abs(icon.top + icon.size / 2 - size * geometry.iconCenterY) < 1e-9);
      assert.ok(
        Math.abs(geometry.iconCenterY - hole.iconCenterY / 1024) < 0.0002,
        `${key}: centro do ícone fora do vermelho`,
      );
    }
  }
  // Sem emblema, o fallback também é seguro e proporcional.
  const fallback = emblemAvatarIconLayout(90);
  assert.ok(fallback.size >= 1);
  assert.ok(Math.abs(fallback.left + fallback.size / 2 - 90 * EMBLEM_AVATAR_CENTER_X_RATIO) < 1e-9);
  const fallbackRatio =
    ((18.5 / AVATAR_PERSON_VIEWBOX) * fallback.size) / (90 * EMBLEM_AVATAR_ICON_DIAMETER_RATIO);
  assert.ok(fallbackRatio >= 0.65 && fallbackRatio <= 0.75);
  assert.deepEqual(emblemAvatarIconLayout(0), emblemAvatarIconLayout(36));
  assert.deepEqual(emblemAvatarIconLayout(90, 'inexistente'), emblemAvatarIconLayout(90));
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
