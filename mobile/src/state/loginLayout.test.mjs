import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  WELCOME_GUTTER,
  WELCOME_LOGO_TOP_GAP,
  WELCOME_SCRIM_LEAD,
  WELCOME_SCRIM_OPAQUE_OFFSET,
  WELCOME_WORDMARK,
  WELCOME_WORDMARK_BASE,
  WELCOME_WORDMARK_PERIOD,
  welcomeLayout,
  welcomeScrimOpacityAt,
} from './loginLayout.ts';

const INK = '#F5F5F7';
const MUTED = '#D4D4D8';
const SCRIM = '#111111';
// Letras grandes claras da arte (p90 medido ~210) atrás do título/CTA.
const BRIGHT_ART = [210, 210, 210];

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

/** Contraste do texto sobre uma letra clara da arte escurecida pelo scrim. */
function contrastOverBrightArt(layout, y, color = INK) {
  const alpha = welcomeScrimOpacityAt(layout, y);
  const scrim = hexToRgb(SCRIM);
  const blended = BRIGHT_ART.map((value, index) => value * (1 - alpha) + scrim[index] * alpha);
  const lighter = Math.max(luminance(blended), luminance(hexToRgb(color)));
  const darker = Math.min(luminance(blended), luminance(hexToRgb(color)));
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
  { name: '360x740 S8 (gesto)', width: 360, height: 740, insets: GESTURE },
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

      assert.ok(layout.width > 0 && layout.height > 0 && layout.contentWidth > 0);
      assert.ok(usableHeight > 0);

      // Shell já aplica paddingTop: insets.top — o inset entra uma única vez.
      assert.equal(layout.windowHeight, device.height);
      assert.equal(height, device.height - device.insets.top);
      assert.equal(logo.top, WELCOME_LOGO_TOP_GAP, 'topo local, sem somar status bar de novo');
      assert.equal(logo.screenTop, device.insets.top + WELCOME_LOGO_TOP_GAP);
      assert.ok(logo.top - device.insets.top < WELCOME_LOGO_TOP_GAP, 'sem inset duplicado');
      assert.equal(logo.left, device.insets.left + WELCOME_GUTTER);
      assert.equal(logo.left, content.paddingLeft, 'gutter único: logo e textos alinhados');
      assert.ok(content.paddingRight >= WELCOME_GUTTER);

      // Arte um pouco mais alta que o original (4%), sem cortar as letras JOGA.
      assert.ok(art.shiftUp > height * 0.04, 'shift maior que os 4% antigos');
      assert.ok(art.shiftFraction >= 0.06 && art.shiftFraction <= 0.1);
      assert.ok(art.left <= 0.001 && art.left + art.width >= layout.width - 0.001);
      assert.ok(art.height >= height - 0.001);
      assert.ok(art.top < 0, 'arte deslocada para cima');
      assert.ok(art.topCropFraction > 0 && art.topCropFraction <= 0.14, 'topo da arte preservado');
      assert.ok(artBottomOf(layout) < height, 'base da arte escondida pelo scrim/fundo');

      // Scrim só na base: começa ~20 px acima do CTA, logo abaixo do ombro.
      assert.ok(scrim.top >= height * 0.3, 'scrim não sobe para o topo/meio');
      assert.ok(scrim.top > logo.bottom + 40, 'wordmark e topo da arte ficam fora do scrim');
      assert.ok(scrim.top <= content.top, 'gradiente começa antes do bloco de CTA');
      assert.equal(content.top - scrim.top, WELCOME_SCRIM_LEAD);
      assert.ok(WELCOME_SCRIM_LEAD <= 24, 'lead curto: gradiente quase na altura do CTA');
      assert.equal(scrim.top + scrim.height, height);
      assert.equal(scrim.opaqueY, scrim.top + scrim.height * WELCOME_SCRIM_OPAQUE_OFFSET);
      assert.equal(welcomeScrimOpacityAt(layout, 0), 0);
      assert.equal(welcomeScrimOpacityAt(layout, scrim.top), 0);
      assert.equal(welcomeScrimOpacityAt(layout, scrim.top - 1), 0);
      // Topo/meio da arte (letras JOGA, cabeça e ombros) sem véu nenhum.
      for (const fraction of [0.15, 0.25, 0.35]) {
        const y = art.top + art.height * fraction;
        assert.ok(y > 0 && y < scrim.top, `arte em ${fraction} acima do scrim`);
        assert.equal(welcomeScrimOpacityAt(layout, y), 0);
      }
      const clearArtY = art.top + art.height * 0.25;
      assert.ok(clearArtY > 0 && clearArtY < scrim.top, 'topo da arte acima do scrim');
      // Logo acima do CTA (metade do lead): fade ainda é fraco.
      const halfLead = scrim.top + (content.top - scrim.top) / 2;
      assert.ok(welcomeScrimOpacityAt(layout, halfLead) <= 0.4);

      // Rampa curta: forte já no topo do título e máximo no rodapé.
      assert.ok(welcomeScrimOpacityAt(layout, content.top) >= 0.63);
      assert.ok(welcomeScrimOpacityAt(layout, content.top + content.title.lineHeight / 2) >= 0.83);
      assert.equal(welcomeScrimOpacityAt(layout, content.bottom), 1);
      assert.ok(scrim.opaqueY <= artBottomOf(layout), 'scrim opaco antes da borda da arte');
      assert.equal(welcomeScrimOpacityAt(layout, artBottomOf(layout)), 1);
      assert.ok(contrastOverBrightArt(layout, content.top) >= 6.5);
      assert.ok(contrastOverBrightArt(layout, content.top + content.title.lineHeight / 2) >= 10);
      const subtitleY =
        content.top + content.title.lineHeight + content.titleGap + content.subtitle.lineHeight / 2;
      assert.ok(contrastOverBrightArt(layout, subtitleY, MUTED) >= 4.5);
      // Botões/rodapé já estão sobre o scrim totalmente opaco (mesmo no
      // cenário mais curto: título e subtítulo em 1 linha cada).
      const earliestButtonY =
        content.top +
        content.title.lineHeight +
        content.titleGap +
        content.subtitle.lineHeight +
        content.gap;
      assert.equal(welcomeScrimOpacityAt(layout, earliestButtonY), 1);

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

function artBottomOf(layout) {
  return layout.art.top + layout.art.height;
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
  assert.equal(layout.logo.top, WELCOME_LOGO_TOP_GAP);
  assert.equal(layout.logo.screenTop, 24 + WELCOME_LOGO_TOP_GAP);
  assert.ok(layout.contentWidth <= 360 - 16 - 8 - WELCOME_GUTTER * 2);
});

test('inset superior do Shell não é somado duas vezes (S8 e moto g7 play)', () => {
  const s8 = welcomeLayout({
    width: 360,
    height: 740,
    insets: { top: 24, bottom: 24, left: 0, right: 0 },
    secondaryButton: false,
  });
  assert.equal(s8.logo.top, 8);
  assert.equal(s8.logo.screenTop, 32, 'S8: 24 da status bar + 8 de folga');
  assert.equal(s8.logo.left, 20);
  assert.equal(s8.height, 716);
  assert.ok(s8.scrim.top / s8.height >= 0.46 && s8.scrim.top / s8.height <= 0.53);
  assert.ok(s8.content.title.fontSize >= 47);
  assert.ok(s8.content.top >= s8.content.paddingTop);
  assert.ok(s8.content.bottom <= 716 - 24);

  const moto = welcomeLayout({ width: 360, height: 756, insets: GESTURE, secondaryButton: false });
  assert.equal(moto.logo.top, 8);
  assert.equal(moto.logo.screenTop, 32);
  assert.equal(moto.logo.left, 20);
  assert.equal(moto.height, 732);
  assert.ok(moto.content.title.fontSize === 48);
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
  assert.equal(comInset.content.bottom, 732 - 40);
});

test('arte sobe um pouco mais em telas pequenas, mas sem cortar as letras', () => {
  const small = welcomeLayout({ width: 360, height: 640, insets: GESTURE });
  const s8 = welcomeLayout({ width: 360, height: 740, insets: GESTURE });
  const moto = welcomeLayout({ width: 360, height: 756, insets: GESTURE });
  const large = welcomeLayout({ width: 360, height: 800, insets: GESTURE });
  assert.ok(small.art.shiftFraction > s8.art.shiftFraction);
  assert.ok(s8.art.shiftFraction > moto.art.shiftFraction);
  assert.ok(moto.art.shiftFraction > large.art.shiftFraction);
  assert.ok(small.art.shiftUp > moto.art.shiftUp);
  assert.equal(small.art.shiftFraction, 0.1);
  assert.ok(large.art.shiftFraction >= 0.06 && large.art.shiftFraction <= 0.07);
  assert.ok(small.art.topCropFraction <= 0.14);
  assert.ok(moto.art.topCropFraction <= 0.09);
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
    secondaryButton: false,
  });
  assert.ok(layout.content.title.fontSize >= 46);
  assert.ok(layout.content.top >= layout.content.paddingTop);
  assert.ok(layout.content.bottom <= layout.height - 48);
  assert.ok(layout.scrim.top / layout.height >= 0.46);
  assert.ok(welcomeScrimOpacityAt(layout, layout.content.top) >= 0.7);
  assert.ok(
    contrastOverBrightArt(layout, layout.content.top + layout.content.title.lineHeight / 2) >= 10,
  );
});

test('scrim só começa abaixo do ombro da arte e deixa letras/cabeça/ombros intocados', () => {
  // Na arte auth.webp a linha do ombro fica a ~55% da altura da imagem.
  const SHOULDER_ART_FRACTION = 0.55;
  const cases = [
    ['S8 gesto', 360, 740, { top: 24, bottom: 0, left: 0, right: 0 }],
    ['S8 3 botões', 360, 740, { top: 24, bottom: 48, left: 0, right: 0 }],
    ['moto g7 play gesto', 360, 756, { top: 24, bottom: 0, left: 0, right: 0 }],
    ['moto g7 play 3 botões', 360, 756, { top: 28, bottom: 48, left: 0, right: 0 }],
    ['360x640 gesto', 360, 640, { top: 24, bottom: 0, left: 0, right: 0 }],
    ['360x800', 360, 800, { top: 24, bottom: 24, left: 0, right: 0 }],
  ];
  for (const [name, width, height, insets] of cases) {
    const layout = welcomeLayout({ width, height, insets, secondaryButton: false });
    const shoulderY = layout.art.top + layout.art.height * SHOULDER_ART_FRACTION;
    assert.ok(layout.scrim.top / layout.height >= 0.46, `${name}: scrim abaixo de 46% da tela`);
    assert.ok(layout.scrim.top >= shoulderY, `${name}: scrim começa abaixo da linha do ombro`);
    assert.ok(
      layout.scrim.top - shoulderY <= layout.height * 0.06,
      `${name}: início do scrim próximo do ombro`,
    );
    // Do topo até o início do scrim (letras, cabeça, ombros e tronco superior)
    // o alpha é exatamente zero.
    for (const y of [
      0,
      layout.logo.bottom,
      layout.art.top + layout.art.height * 0.4,
      shoulderY,
      layout.scrim.top,
    ]) {
      assert.equal(welcomeScrimOpacityAt(layout, y), 0, `${name}: arte limpa em y=${y}`);
    }
    assert.ok(layout.content.top - layout.scrim.top === WELCOME_SCRIM_LEAD);
    assert.ok(welcomeScrimOpacityAt(layout, layout.content.top) >= 0.7, `${name}: alpha no título`);
    assert.ok(
      welcomeScrimOpacityAt(layout, layout.content.top + layout.content.title.lineHeight / 2) >=
        0.85,
    );
    assert.ok(contrastOverBrightArt(layout, layout.content.top) >= 6.5);
    assert.ok(
      contrastOverBrightArt(layout, layout.content.top + layout.content.title.lineHeight / 2) >= 10,
    );
  }
});

test('wordmark é JOGA. com ponto final vermelho como texto na mesma linha', () => {
  assert.equal(WELCOME_WORDMARK, 'JOGA.');
  assert.equal(WELCOME_WORDMARK_BASE, 'JOGA');
  assert.equal(WELCOME_WORDMARK_PERIOD, '.');

  const source = readFileSync(new URL('../screens/entrance.tsx', import.meta.url), 'utf8');
  const welcomeSource = source.slice(
    source.indexOf('function Welcome()'),
    source.indexOf('function OnboardingOne()'),
  );
  assert.match(
    welcomeSource,
    /\{WELCOME_WORDMARK_BASE\}[\s\S]{0,160}\{WELCOME_WORDMARK_PERIOD\}/,
    'ponto renderizado junto do texto JOGA',
  );
  assert.match(
    welcomeSource,
    /<Text style=\{\{ color: palette\.lime \}\}>\{WELCOME_WORDMARK_PERIOD\}<\/Text>/,
    'ponto vermelho no mesmo Text (linha de base do período)',
  );
  assert.ok(!welcomeSource.includes('logo.dotSize'), 'sem bolinha flutuante separada');
});
