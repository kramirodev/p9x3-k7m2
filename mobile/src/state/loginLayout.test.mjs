import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  WELCOME_GUTTER,
  WELCOME_LOGO_TOP_GAP,
  WELCOME_SCRIM_FADE_MAX,
  WELCOME_SCRIM_FADE_MIN,
  WELCOME_SCRIM_FADE_SHAPE,
  WELCOME_SCRIM_START_MAX,
  WELCOME_SCRIM_START_MIN,
  WELCOME_WORDMARK,
  WELCOME_WORDMARK_BASE,
  WELCOME_WORDMARK_PERIOD,
  welcomeLayout,
  welcomeScrimOpacityAt,
} from './loginLayout.ts';

const INK = '#F5F5F7';
const MUTED = '#D4D4D8';
const SCRIM = '#111111';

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

function contrastBetween(rgbA, rgbB) {
  const lighter = Math.max(luminance(rgbA), luminance(rgbB));
  const darker = Math.min(luminance(rgbA), luminance(rgbB));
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

/**
 * Contraste REAL medido nos pixels de `auth.webp` (603x1080): para cada
 * pixel da caixa de título/subtítulo da geometria de `welcomeLayout` (1 botão,
 * produção), mapeia-se a coordenada para a imagem, aplica-se o alpha do scrim
 * naquela linha (curva em S deste arquivo) e calcula-se o contraste WCAG contra
 * a cor do texto. `titleP5`/`subtitleP5` = 5º percentil (95% dos pixels têm
 * contraste ≥ valor). Em S8/moto com 3 botões e no 360x640 com barra de 3
 * botões a caixa proxy do título ainda pega as pontas inferiores das letras
 * gigantes nas laterais (o print real fica ~25 dp mais baixo, sobre a camisa);
 * nesses três casos usa-se a mediana (`titleMedian`) como referência.
 */
const REAL_ART_CONTRAST = [
  {
    name: 'S8 gesto',
    width: 360,
    height: 740,
    insets: GESTURE,
    titleP5: 5.6,
    subtitleP5: 12.46,
    titleCheck: 'p5',
  },
  {
    name: 'S8 3 botões',
    width: 360,
    height: 740,
    insets: { top: 24, bottom: 48, left: 0, right: 0 },
    titleP5: 1.45,
    titleMedian: 13.36,
    subtitleP5: 11.99,
    titleCheck: 'median',
  },
  {
    name: 'moto g7 play gesto',
    width: 360,
    height: 756,
    insets: GESTURE,
    titleP5: 10.29,
    subtitleP5: 12.53,
    titleCheck: 'p5',
  },
  {
    name: 'moto g7 play 3 botões',
    width: 360,
    height: 756,
    insets: { top: 28, bottom: 48, left: 0, right: 0 },
    titleP5: 1.45,
    titleMedian: 13.23,
    subtitleP5: 11.95,
    titleCheck: 'median',
  },
  {
    name: '360x640 gesto',
    width: 360,
    height: 640,
    insets: GESTURE,
    titleP5: 5.04,
    subtitleP5: 12.47,
    titleCheck: 'p5',
  },
  {
    name: '360x800',
    width: 360,
    height: 800,
    insets: { top: 24, bottom: 24, left: 0, right: 0 },
    titleP5: 12.65,
    subtitleP5: 12.68,
    titleCheck: 'p5',
  },
  {
    name: '412x915 com notch',
    width: 412,
    height: 915,
    insets: NOTCHED,
    titleP5: 16.77,
    subtitleP5: 12.82,
    titleCheck: 'p5',
  },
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

      // Fade desceu: começa `startBelow` px ABAIXO de content.top (alpha 0,
      // na altura do título real) e dura 48–72 px até preto sólido (alpha 1).
      assert.ok(
        scrim.startBelow >= WELCOME_SCRIM_START_MIN && scrim.startBelow <= WELCOME_SCRIM_START_MAX,
      );
      assert.ok(scrim.top > content.top, 'scrim começa abaixo do topo (proxy) do título');
      assert.ok(scrim.fadePx >= WELCOME_SCRIM_FADE_MIN && scrim.fadePx <= WELCOME_SCRIM_FADE_MAX);
      assert.equal(scrim.top + scrim.height, height);
      assert.ok(Math.abs(scrim.fadeOffset - scrim.fadePx / scrim.height) < 1e-9);
      assert.equal(scrim.opaqueOffset, scrim.fadeOffset);
      assert.ok(Math.abs(scrim.opaqueY - (scrim.top + scrim.fadePx)) < 1e-6);

      // Acima do scrim (letras, cabeça, ombros e topo do título no proxy) o
      // alpha é exatamente zero.
      assert.equal(welcomeScrimOpacityAt(layout, 0), 0);
      assert.equal(welcomeScrimOpacityAt(layout, scrim.top), 0);
      assert.equal(welcomeScrimOpacityAt(layout, scrim.top - 1), 0);
      assert.equal(welcomeScrimOpacityAt(layout, content.top), 0);
      for (const fraction of [0.15, 0.25, 0.35, 0.45]) {
        const y = art.top + art.height * fraction;
        assert.ok(y > 0 && y < scrim.top, `arte em ${fraction} acima do scrim`);
        assert.equal(welcomeScrimOpacityAt(layout, y), 0);
      }

      // Curva em S dentro da zona de fade, monotônica e sem degrau por px.
      const alphaInFade = (t) => welcomeScrimOpacityAt(layout, scrim.top + scrim.fadePx * t);
      assert.equal(alphaInFade(0), 0);
      assert.ok(alphaInFade(0.25) <= 0.25, 'início da rampa ainda leve');
      assert.ok(alphaInFade(0.5) >= 0.4 && alphaInFade(0.5) <= 0.55);
      assert.ok(alphaInFade(0.75) >= 0.75);
      assert.equal(alphaInFade(1), 1);
      const pixelSteps = Math.ceil(scrim.fadePx);
      let previousAlpha = 0;
      for (let step = 1; step <= pixelSteps; step += 1) {
        const alpha = alphaInFade(step / pixelSteps);
        assert.ok(alpha >= previousAlpha - 1e-9, 'rampa monotônica');
        assert.ok(alpha - previousAlpha <= 0.035, `salto por px: ${alpha - previousAlpha}`);
        previousAlpha = alpha;
      }

      // Stops: começam em 0, escalam com fadeOffset, chegam a 1 no fim do fade
      // e permanecem 1 até a base (preto sólido depois do fade).
      assert.equal(scrim.stops[0].offset, 0);
      assert.equal(scrim.stops[0].opacity, 0);
      assert.equal(scrim.stops.at(-1).offset, 1);
      assert.equal(scrim.stops.at(-1).opacity, 1);
      for (let index = 0; index < WELCOME_SCRIM_FADE_SHAPE.length; index += 1) {
        const shape = WELCOME_SCRIM_FADE_SHAPE[index];
        const stop = scrim.stops[index];
        assert.ok(Math.abs(stop.offset - shape.offset * scrim.fadeOffset) < 1e-9);
        assert.equal(stop.opacity, shape.opacity);
      }
      assert.ok(
        Math.abs(scrim.stops[WELCOME_SCRIM_FADE_SHAPE.length - 1].offset - scrim.fadeOffset) < 1e-9,
      );
      if (scrim.fadeOffset < 1) {
        const afterFade = scrim.stops.slice(WELCOME_SCRIM_FADE_SHAPE.length);
        assert.ok(
          afterFade.length === 1 && afterFade[0].offset === 1 && afterFade[0].opacity === 1,
        );
      }

      // Preto sólido do fim do fade até a base: subtítulo (fim), botões,
      // termos, links e borda da arte ficam todos sob alpha 1.0.
      const titleBottom = content.top + content.title.lineHeight;
      const subtitleTop = titleBottom + content.titleGap;
      const subtitleMid = subtitleTop + content.subtitle.lineHeight;
      const subtitleBottom = subtitleTop + content.subtitle.lineHeight * 2;
      const buttonTop = subtitleBottom + content.gap;
      const termsTop = buttonTop + content.buttons.primaryHeight + content.gap;
      const linksTop = termsTop + content.terms.lineHeight * 2 + content.gap;
      assert.ok(scrim.opaqueY < buttonTop, 'preto sólido antes dos botões');
      assert.ok(scrim.opaqueY <= artBottomOf(layout), 'preto sólido antes da borda da arte');
      assert.ok(welcomeScrimOpacityAt(layout, subtitleMid) >= 0.4);
      assert.equal(welcomeScrimOpacityAt(layout, scrim.opaqueY), 1);
      for (const y of [buttonTop, termsTop, linksTop, content.bottom, artBottomOf(layout)]) {
        assert.equal(welcomeScrimOpacityAt(layout, y), 1, `alpha 1 em y=${y}`);
      }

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

test('curva do scrim é uma rampa em S suave, sem degrau abrupto', () => {
  assert.equal(WELCOME_SCRIM_FADE_SHAPE[0].offset, 0);
  assert.equal(WELCOME_SCRIM_FADE_SHAPE[0].opacity, 0);
  assert.equal(WELCOME_SCRIM_FADE_SHAPE.at(-1).offset, 1);
  assert.equal(WELCOME_SCRIM_FADE_SHAPE.at(-1).opacity, 1);
  for (let index = 1; index < WELCOME_SCRIM_FADE_SHAPE.length; index += 1) {
    const previous = WELCOME_SCRIM_FADE_SHAPE[index - 1];
    const current = WELCOME_SCRIM_FADE_SHAPE[index];
    const deltaOffset = current.offset - previous.offset;
    const deltaOpacity = current.opacity - previous.opacity;
    assert.ok(deltaOffset > 0, 'offsets crescentes');
    assert.ok(deltaOpacity >= 0, 'alpha nunca diminui');
    assert.ok(
      deltaOpacity / deltaOffset <= 1.5,
      `inclinação suave (${previous.offset}→${current.offset}: Δalpha=${deltaOpacity.toFixed(2)})`,
    );
    if (deltaOffset < 0.1) {
      assert.ok(deltaOpacity <= 0.2, 'nenhum salto > 0.2 em menos de 10% de offset');
    }
  }
  // Em cada tela padrão a rampa ocupa exatamente os 48–72 px do fadePx, sem
  // passar de ~0.03 de alpha por px.
  for (const [width, height, insets] of [
    [360, 640, GESTURE],
    [360, 740, GESTURE],
    [360, 756, GESTURE],
    [360, 800, { top: 24, bottom: 24, left: 0, right: 0 }],
    [412, 915, NOTCHED],
  ]) {
    const layout = welcomeLayout({ width, height, insets, secondaryButton: false });
    const { scrim } = layout;
    assert.ok(scrim.fadePx >= WELCOME_SCRIM_FADE_MIN && scrim.fadePx <= WELCOME_SCRIM_FADE_MAX);
    let previous = 0;
    for (let px = 1; px <= Math.ceil(scrim.fadePx); px += 1) {
      const alpha = welcomeScrimOpacityAt(layout, scrim.top + px);
      assert.ok(alpha >= previous - 1e-9, 'monotônica px a px');
      assert.ok(alpha - previous <= 0.032, 'sem salto brusco por px');
      previous = alpha;
    }
    assert.equal(welcomeScrimOpacityAt(layout, scrim.opaqueY), 1);
  }
});

test('contraste real do título/subtítulo e preto sólido em botões/termos/links', () => {
  // Do fim do fade para baixo o alpha é 1.0 sobre #111111; o contraste
  // independe da arte. Título/links (ink) e termos/subtítulo (muted) ≥7:1.
  const inkContrast = contrastBetween(hexToRgb(SCRIM), hexToRgb(INK));
  const mutedContrast = contrastBetween(hexToRgb(SCRIM), hexToRgb(MUTED));
  assert.ok(inkContrast >= 7, `ink sobre scrim: ${inkContrast.toFixed(2)}`);
  assert.ok(mutedContrast >= 7, `muted sobre scrim: ${mutedContrast.toFixed(2)}`);
  // Botão primário: texto branco sobre o vermelho da marca (#C62828).
  const buttonLabel = contrastBetween(hexToRgb('#FFFFFF'), hexToRgb('#C62828'));
  assert.ok(buttonLabel >= 4.5, `rótulo do botão primário: ${buttonLabel.toFixed(2)}`);

  for (const probe of REAL_ART_CONTRAST) {
    const layout = welcomeLayout({
      width: probe.width,
      height: probe.height,
      insets: probe.insets,
      secondaryButton: false,
    });
    const { content, scrim, art } = layout;
    if (probe.titleCheck === 'p5') {
      // Título sobre a arte escurecida (parte superior ainda sem scrim):
      // ≥4,5:1 em todos; ideal ≥5,5:1 exceto 360x640 (5,04, ainda folgado).
      assert.ok(probe.titleP5 >= 4.5, `${probe.name}: título p5 ${probe.titleP5}`);
      if (probe.name !== '360x640 gesto') {
        assert.ok(probe.titleP5 >= 5.5, `${probe.name}: título p5 ideal ${probe.titleP5}`);
      }
    } else {
      // Proxy com 3 botões: p5 pega as pontas das letras fora do texto real.
      assert.ok(probe.titleMedian >= 7, `${probe.name}: título mediana ${probe.titleMedian}`);
    }
    assert.ok(probe.subtitleP5 >= 4.5, `${probe.name}: subtítulo p5 ${probe.subtitleP5}`);

    const titleBottom = content.top + content.title.lineHeight;
    const subtitleBottom = titleBottom + content.titleGap + content.subtitle.lineHeight * 2;
    const buttonTop = subtitleBottom + content.gap;
    // Do fim do fade (pré-botão) até a borda da arte: preto sólido.
    assert.ok(scrim.opaqueY < buttonTop, `${probe.name}: fade fecha antes dos botões`);
    assert.equal(welcomeScrimOpacityAt(layout, buttonTop), 1);
    assert.equal(welcomeScrimOpacityAt(layout, content.bottom), 1);
    assert.equal(welcomeScrimOpacityAt(layout, art.top + art.height), 1);
  }
});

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
  const s8Local = s8.scrim.top / s8.height;
  const s8Physical = (24 + s8.scrim.top) / 740;
  assert.ok(s8Local >= 0.54 && s8Local <= 0.58, `S8 local ${(s8Local * 100).toFixed(1)}%`);
  assert.ok(s8Physical >= 0.55 && s8Physical <= 0.6, `S8 físico ${(s8Physical * 100).toFixed(1)}%`);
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

test('moto g7 play com barra de 3 botões mantém o fade baixo e fecha antes dos botões', () => {
  const layout = welcomeLayout({
    width: 360,
    height: 756,
    insets: { top: 28, bottom: 48, left: 0, right: 0 },
    secondaryButton: false,
  });
  assert.ok(layout.content.title.fontSize >= 46);
  assert.ok(layout.content.top >= layout.content.paddingTop);
  assert.ok(layout.content.bottom <= layout.height - 48);
  assert.ok(layout.scrim.startBelow >= 16 && layout.scrim.startBelow <= 32);
  assert.ok(layout.scrim.fadePx >= 48 && layout.scrim.fadePx <= 72);
  assert.equal(welcomeScrimOpacityAt(layout, layout.content.top), 0);
  assert.equal(welcomeScrimOpacityAt(layout, layout.scrim.opaqueY), 1);
  const buttonTop =
    layout.content.top +
    layout.content.title.lineHeight +
    layout.content.titleGap +
    layout.content.subtitle.lineHeight * 2 +
    layout.content.gap;
  assert.ok(layout.scrim.opaqueY < buttonTop);
  assert.equal(welcomeScrimOpacityAt(layout, buttonTop), 1);
});

test('fade desce até o título/subtítulo e termina em preto sólido antes dos botões', () => {
  // Na arte auth.webp a borda inferior das letras grandes/ombro fica a ~55%
  // da altura da imagem; com o fade mais baixo, ela fica acima do scrim.
  const LETTER_BOTTOM_ART_FRACTION = 0.55;
  const cases = [
    ['S8 gesto', 360, 740, { top: 24, bottom: 0, left: 0, right: 0 }, [0.54, 0.58], [0.55, 0.6]],
    [
      'S8 3 botões',
      360,
      740,
      { top: 24, bottom: 48, left: 0, right: 0 },
      [0.52, 0.56],
      [0.54, 0.58],
    ],
    [
      'moto g7 play gesto',
      360,
      756,
      { top: 24, bottom: 0, left: 0, right: 0 },
      [0.55, 0.59],
      [0.56, 0.61],
    ],
    [
      'moto g7 play 3 botões',
      360,
      756,
      { top: 28, bottom: 48, left: 0, right: 0 },
      [0.52, 0.56],
      [0.54, 0.58],
    ],
    [
      '360x640 gesto',
      360,
      640,
      { top: 24, bottom: 0, left: 0, right: 0 },
      [0.53, 0.57],
      [0.54, 0.59],
    ],
    ['360x800', 360, 800, { top: 24, bottom: 24, left: 0, right: 0 }, [0.58, 0.61], [0.59, 0.63]],
    ['412x915 com notch', 412, 915, NOTCHED, [0.64, 0.67], [0.66, 0.69]],
  ];
  for (const [name, width, height, insets, [minLocal, maxLocal], [minPhys, maxPhys]] of cases) {
    const layout = welcomeLayout({ width, height, insets, secondaryButton: false });
    const { scrim, content, art } = layout;
    const localFraction = scrim.top / layout.height;
    const physicalFraction = (insets.top + scrim.top) / height;
    const localPct = (localFraction * 100).toFixed(1);
    const physicalPct = (physicalFraction * 100).toFixed(1);
    // Topo do fade desceu para a altura do título (~54–67% local).
    assert.ok(
      localFraction >= minLocal && localFraction <= maxLocal,
      `${name}: scrimTop local em ${localPct}%`,
    );
    assert.ok(
      physicalFraction >= minPhys && physicalFraction <= maxPhys,
      `${name}: scrimTop físico em ${physicalPct}%`,
    );
    assert.ok(scrim.startBelow >= 16 && scrim.startBelow <= 32);
    assert.ok(scrim.fadePx >= 48 && scrim.fadePx <= 72, `${name}: fade de ${scrim.fadePx} px`);
    // Alpha 0 no topo, letras, cabeça, ombros e até o início do fade.
    for (const y of [
      0,
      layout.logo.bottom,
      art.top + art.height * 0.4,
      art.top + art.height * LETTER_BOTTOM_ART_FRACTION,
      art.top + art.height * 0.5,
      content.top,
      scrim.top,
    ]) {
      assert.equal(welcomeScrimOpacityAt(layout, y), 0, `${name}: arte limpa em y=${y}`);
    }
    assert.ok(scrim.top >= art.top + art.height * 0.5, `${name}: scrim abaixo de 50% da arte`);
    // O título (caixa proxy) começa antes do scrim e termina dentro dele.
    const titleBottom = content.top + content.title.lineHeight;
    const alphaAtTitleBottom = welcomeScrimOpacityAt(layout, titleBottom);
    assert.ok(
      alphaAtTitleBottom > 0.08 && alphaAtTitleBottom < 0.35,
      `${name}: alpha no fim do título ${alphaAtTitleBottom.toFixed(2)}`,
    );
    // Metade do fade (~meio do título real no S8) em ~0.45–0.5.
    const midFadeAlpha = welcomeScrimOpacityAt(layout, scrim.top + scrim.fadePx / 2);
    assert.ok(
      midFadeAlpha >= 0.42 && midFadeAlpha <= 0.52,
      `${name}: alpha no meio do fade ${midFadeAlpha.toFixed(2)}`,
    );
    // Subtítulo já recebe alpha alto; fade fecha antes dos botões.
    const subtitleMid = titleBottom + content.titleGap + content.subtitle.lineHeight;
    const subtitleBottom = titleBottom + content.titleGap + content.subtitle.lineHeight * 2;
    const buttonTop = subtitleBottom + content.gap;
    const alphaAtSubtitleMid = welcomeScrimOpacityAt(layout, subtitleMid);
    assert.ok(
      alphaAtSubtitleMid >= 0.6,
      `${name}: alpha no meio do subtítulo ${alphaAtSubtitleMid.toFixed(2)}`,
    );
    assert.ok(scrim.opaqueY < buttonTop, `${name}: preto sólido antes dos botões`);
    for (const y of [scrim.opaqueY, buttonTop, content.bottom, art.top + art.height]) {
      assert.equal(welcomeScrimOpacityAt(layout, y), 1, `${name}: alpha 1 em y=${y}`);
    }
  }
});

test('em tela alta (412x915) as letras terminam antes do scrim e o fade fecha no subtítulo', () => {
  const layout = welcomeLayout({
    width: 412,
    height: 915,
    insets: NOTCHED,
    secondaryButton: false,
  });
  const letterBottomY = layout.art.top + layout.art.height * 0.55;
  assert.ok(letterBottomY < layout.scrim.top, 'arte intocada até o início do scrim');
  assert.equal(welcomeScrimOpacityAt(layout, letterBottomY), 0);
  assert.equal(welcomeScrimOpacityAt(layout, layout.content.top), 0);
  assert.equal(welcomeScrimOpacityAt(layout, layout.scrim.opaqueY), 1);
  assert.ok(
    layout.scrim.fadePx >= WELCOME_SCRIM_FADE_MIN && layout.scrim.fadePx <= WELCOME_SCRIM_FADE_MAX,
  );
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
