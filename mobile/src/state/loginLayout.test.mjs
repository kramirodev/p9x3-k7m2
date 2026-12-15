import assert from 'node:assert/strict';
import test from 'node:test';

import {
  WELCOME_GUTTER,
  WELCOME_LOGO_TOP_GAP,
  WELCOME_SCRIM_OPAQUE_OFFSET,
  welcomeLayout,
  welcomeScrimOpacityAt,
} from './loginLayout.ts';

const INK = '#F5F5F7';
const SCRIM = '#111111';
// Pior caso de fundo da arte (letras grandes claras) atrás do título.
const BRIGHT_ART = [235, 235, 235];

function luminance([r, g, b]) {
  const channel = (value) => {
    const normalized = value / 255;
    return normalized <= 0.03928 ? normalized / 12.92 : Math.pow((normalized + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function hexToRgb(hex) {
  return [1, 3, 5].map((index) => parseInt(hex.slice(index, index + 2), 16));
}

/** Contraste do título sobre uma letra clara da arte escurecida pelo scrim. */
function titleContrastAt(layout, y) {
  const alpha = welcomeScrimOpacityAt(layout, y);
  const scrim = hexToRgb(SCRIM);
  const blended = BRIGHT_ART.map((value, index) => value * (1 - alpha) + scrim[index] * alpha);
  const lighter = Math.max(luminance(blended), luminance(hexToRgb(INK)));
  const darker = Math.min(luminance(blended), luminance(hexToRgb(INK)));
  return (lighter + 0.05) / (darker + 0.05);
}

const GESTURE = { top: 24, bottom: 0, left: 0, right: 0 };
const NOTCHED = { top: 44, bottom: 34, left: 0, right: 0 };

const DEVICES = [
  { name: '360x640 pequeno (gesto)', width: 360, height: 640, insets: GESTURE },
  {
    name: '360x640 pequeno (pior caso)',
    width: 360,
    height: 640,
    insets: { top: 32, bottom: 48, left: 0, right: 0 },
  },
  { name: '360x756 moto g7 play (gesto)', width: 360, height: 756, insets: GESTURE },
  {
    name: '360x756 moto g7 play (3 botões)',
    width: 360,
    height: 756,
    insets: { top: 28, bottom: 48, left: 0, right: 0 },
  },
  {
    name: '360x800 médio',
    width: 360,
    height: 800,
    insets: { top: 24, bottom: 24, left: 0, right: 0 },
  },
  { name: '412x915 grande com notch', width: 412, height: 915, insets: NOTCHED },
];

for (const device of DEVICES) {
  for (const secondaryButton of [true, false]) {
    test(`${device.name} · ${secondaryButton ? '2 botões' : '1 botão'}: wordmark, arte, scrim e CTA`, () => {
      const layout = welcomeLayout({ ...device, secondaryButton });
      const { logo, art, scrim, content, height, usableHeight } = layout;

      assert.ok(widthPositive(layout), 'largura/altura válidas');
      assert.ok(usableHeight > 0);

      // Wordmark no canto superior esquerdo útil: inset + gutter, alinhado ao CTA.
      assert.equal(logo.left, device.insets.left + WELCOME_GUTTER);
      assert.equal(logo.top, device.insets.top + WELCOME_LOGO_TOP_GAP);
      assert.ok(logo.top >= device.insets.top, 'wordmark abaixo da status bar');
      assert.ok(logo.top - device.insets.top <= 10, 'wordmark colado no topo útil');
      assert.equal(logo.left, content.paddingLeft, 'gutter único: logo e textos alinhados');
      assert.ok(content.paddingRight >= WELCOME_GUTTER);

      // Arte sobe de verdade e continua cobrindo a largura sem sobra lateral.
      assert.ok(art.shiftUp > height * 0.04, 'shift maior que os 4% antigos');
      assert.ok(art.shiftFraction >= 0.08 && art.shiftFraction <= 0.19);
      assert.ok(art.left <= 0.001 && art.left + art.width >= layout.width - 0.001);
      assert.ok(art.height >= height - 0.001);
      assert.ok(art.top < 0, 'arte deslocada para cima');
      assert.ok(art.top + art.height < height, 'base da arte escondida pelo scrim/fundo');
      assert.ok(-art.top / art.height <= 0.22, 'recorte do topo da arte moderado');

      // Scrim: começa abaixo do wordmark, cobre todo o bloco e fica opaco antes
      // da borda inferior da arte (sem costura).
      assert.ok(scrim.top > logo.bottom, 'scrim não escurece o wordmark');
      assert.ok(scrim.height > 0);
      assert.equal(scrim.top + scrim.height, height);
      assert.ok(scrim.top <= content.top, 'scrim cobre o topo do bloco');
      assert.equal(
        welcomeScrimOpacityAt(layout, scrim.top + scrim.height * WELCOME_SCRIM_OPAQUE_OFFSET),
        1,
      );
      assert.equal(welcomeScrimOpacityAt(layout, art.top + art.height), 1);
      assert.equal(welcomeScrimOpacityAt(layout, content.bottom), 1);
      assert.ok(welcomeScrimOpacityAt(layout, content.top) >= 0.8);
      assert.ok(titleContrastAt(layout, content.top + content.title.lineHeight / 2) >= 7);

      // CTA/botões dentro da área útil, sem estouro nem colisão com o logo.
      assert.ok(content.top >= content.paddingTop, 'bloco abaixo do wordmark');
      assert.ok(content.top >= 0);
      assert.ok(content.height > 0);
      assert.ok(content.bottom <= height - device.insets.bottom + 0.001);
      assert.equal(content.bottom, height - content.paddingBottom);
      assert.equal(content.top + content.height, content.bottom);
      assert.ok(content.buttons.primaryHeight >= 44, 'alvo de toque mínimo');
      assert.ok(content.buttons.secondaryHeight >= 44);
      assert.ok(content.buttonGap > 0 && content.gap > 0 && content.titleGap > 0);
    });
  }
}

function widthPositive(layout) {
  return layout.width > 0 && layout.height > 0 && layout.contentWidth > 0;
}

test('logo no topo esquerdo respeita inset lateral e mantém o gutter do conteúdo', () => {
  const layout = welcomeLayout({
    width: 360,
    height: 756,
    insets: { top: 24, bottom: 0, left: 16, right: 8 },
  });
  assert.equal(layout.logo.left, 16 + WELCOME_GUTTER);
  assert.equal(layout.content.paddingLeft, 16 + WELCOME_GUTTER);
  assert.equal(layout.content.paddingRight, 8 + WELCOME_GUTTER);
  assert.equal(layout.logo.top, 24 + 8);
  assert.ok(layout.contentWidth <= 360 - 16 - 8 - WELCOME_GUTTER * 2);
});

test('inset inferior ausente usa fallback de 24 dp', () => {
  const semInset = welcomeLayout({ width: 360, height: 756, insets: GESTURE });
  assert.equal(semInset.content.paddingBottom, 24 + 16);
  const comInset = welcomeLayout({
    width: 360,
    height: 756,
    insets: { top: 24, bottom: 24, left: 0, right: 0 },
  });
  assert.equal(comInset.content.paddingBottom, 24 + 16);
  assert.equal(comInset.content.bottom, 756 - 40);
});

test('arte sobe proporcionalmente mais em telas pequenas', () => {
  const small = welcomeLayout({ width: 360, height: 640, insets: GESTURE });
  const moto = welcomeLayout({ width: 360, height: 756, insets: GESTURE });
  const large = welcomeLayout({ width: 360, height: 800, insets: GESTURE });
  assert.ok(small.art.shiftFraction > moto.art.shiftFraction);
  assert.ok(moto.art.shiftFraction > large.art.shiftFraction);
  assert.ok(small.art.shiftUp > moto.art.shiftUp);
  assert.ok(moto.art.shiftUp > large.art.shiftUp);
  assert.equal(small.art.shiftUp, Math.round(small.art.height * 0.19));
  assert.ok(large.art.shiftFraction >= 0.08 && large.art.shiftFraction <= 0.09);
  assert.ok(moto.art.shiftFraction >= 0.12 && moto.art.shiftFraction <= 0.14);
});

test('tipografia compacta em 360x640 e original a partir do moto g7 play / 800+', () => {
  const small = welcomeLayout({ width: 360, height: 640, insets: GESTURE });
  assert.equal(small.compact, 0);
  assert.equal(small.content.title.fontSize, 40);
  assert.equal(small.content.title.lineHeight, 38);
  assert.equal(small.content.gap, 16);
  assert.equal(small.content.buttonGap, 10);
  assert.equal(small.content.buttons.primaryHeight, 48);
  assert.equal(small.content.buttons.secondaryHeight, 46);

  const moto = welcomeLayout({ width: 360, height: 756, insets: GESTURE });
  assert.equal(moto.compact, 1);
  assert.equal(moto.content.title.fontSize, 48);
  assert.equal(moto.content.title.lineHeight, 44);
  assert.equal(moto.content.title.letterSpacing, -0.8);
  assert.equal(moto.content.gap, 20);
  assert.equal(moto.content.buttons.primaryHeight, 52);
  assert.equal(moto.content.buttons.secondaryHeight, 50);

  const large = welcomeLayout({ width: 412, height: 915, insets: NOTCHED });
  assert.equal(large.compact, 1);
  assert.equal(large.content.title.fontSize, 48);
  assert.equal(large.content.title.lineHeight, 44);
  assert.equal(large.content.gap, 20);
  assert.equal(large.content.buttonGap, 12);
  assert.equal(large.content.buttons.primaryHeight, 52);
});

test('moto g7 play com barra de 3 botões ainda cabe e mantém contraste', () => {
  const layout = welcomeLayout({
    width: 360,
    height: 756,
    insets: { top: 28, bottom: 48, left: 0, right: 0 },
  });
  assert.ok(layout.content.title.fontSize >= 46);
  assert.ok(layout.content.top >= layout.content.paddingTop);
  assert.ok(layout.content.bottom <= 756 - 48);
  assert.ok(welcomeScrimOpacityAt(layout, layout.content.top) >= 0.85);
  assert.ok(titleContrastAt(layout, layout.content.top + layout.content.title.lineHeight / 2) >= 9);
});
