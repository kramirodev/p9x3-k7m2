import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  WELCOME_GUTTER,
  WELCOME_LOGO_TOP_GAP,
  WELCOME_SCRIM_FADE_MAX,
  WELCOME_SCRIM_FADE_MIN,
  WELCOME_SCRIM_FADE_SHAPE,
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

      // Zona de fade: começa perto do fim das letras/ombros, dura 28–48 px e
      // termina em preto sólido exatamente no topo do título.
      assert.ok(scrim.lead >= WELCOME_SCRIM_FADE_MIN && scrim.lead <= WELCOME_SCRIM_FADE_MAX);
      assert.ok(Math.abs(scrim.top - (content.top - scrim.lead)) < 1e-6);
      assert.ok(scrim.top > logo.bottom + 40, 'wordmark e topo da arte ficam fora do scrim');
      assert.equal(scrim.top + scrim.height, height);
      assert.ok(Math.abs(scrim.fadeOffset - scrim.lead / scrim.height) < 1e-9);
      assert.equal(scrim.opaqueOffset, scrim.fadeOffset);
      assert.ok(Math.abs(scrim.opaqueY - content.top) < 1e-6);

      // Acima do scrim (letras, cabeça e ombros) o alpha é exatamente zero.
      assert.equal(welcomeScrimOpacityAt(layout, 0), 0);
      assert.equal(welcomeScrimOpacityAt(layout, scrim.top), 0);
      assert.equal(welcomeScrimOpacityAt(layout, scrim.top - 1), 0);
      for (const fraction of [0.15, 0.25, 0.35]) {
        const y = art.top + art.height * fraction;
        assert.ok(y > 0 && y < scrim.top, `arte em ${fraction} acima do scrim`);
        assert.equal(welcomeScrimOpacityAt(layout, y), 0);
      }

      // Curva em S dentro da zona de fade, monotônica e sem degrau por px.
      const alphaInFade = (t) => welcomeScrimOpacityAt(layout, scrim.top + scrim.lead * t);
      assert.equal(alphaInFade(0), 0);
      assert.ok(alphaInFade(0.25) <= 0.25, 'início da rampa ainda leve');
      assert.ok(alphaInFade(0.5) >= 0.35 && alphaInFade(0.5) <= 0.55);
      assert.ok(alphaInFade(0.75) >= 0.75);
      assert.equal(alphaInFade(1), 1);
      const pixelSteps = Math.ceil(scrim.lead);
      let previousAlpha = 0;
      for (let step = 1; step <= pixelSteps; step += 1) {
        const alpha = alphaInFade(step / pixelSteps);
        assert.ok(alpha >= previousAlpha - 1e-9, 'rampa monotônica');
        assert.ok(alpha - previousAlpha <= 0.048, `salto por px: ${alpha - previousAlpha}`);
        previousAlpha = alpha;
      }

      // Stops: começam em 0, escalam com fadeOffset, chegam a 1 no topo do
      // título e permanecem 1 até a base (sem transição após o título).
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

      // Preto sólido desde o topo do título até a base (título, subtítulo,
      // botões, termos e links ficam todos sobre alpha 1.0).
      const titleMid = content.top + content.title.lineHeight / 2;
      const subtitleTop = content.top + content.title.lineHeight + content.titleGap;
      const termsTop =
        subtitleTop +
        content.subtitle.lineHeight * 2 +
        content.gap +
        content.buttons.primaryHeight +
        content.gap;
      const linksTop = termsTop + content.terms.lineHeight * 2 + content.gap;
      for (const y of [content.top, titleMid, subtitleTop, termsTop, linksTop, content.bottom]) {
        assert.equal(welcomeScrimOpacityAt(layout, y), 1, `alpha 1 em y=${y}`);
      }
      assert.equal(welcomeScrimOpacityAt(layout, artBottomOf(layout)), 1);
      assert.ok(scrim.opaqueY <= artBottomOf(layout), 'preto sólido antes da borda da arte');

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
  // Em cada tela padrão a rampa ocupa exatamente os 28–48 px do lead, sem
  // passar de ~0.045 de alpha por px.
  for (const [width, height, insets] of [
    [360, 640, GESTURE],
    [360, 740, GESTURE],
    [360, 756, GESTURE],
    [360, 800, { top: 24, bottom: 24, left: 0, right: 0 }],
    [412, 915, NOTCHED],
  ]) {
    const layout = welcomeLayout({ width, height, insets, secondaryButton: false });
    const { scrim } = layout;
    assert.ok(scrim.lead >= WELCOME_SCRIM_FADE_MIN && scrim.lead <= WELCOME_SCRIM_FADE_MAX);
    let previous = 0;
    for (let px = 1; px <= Math.ceil(scrim.lead); px += 1) {
      const alpha = welcomeScrimOpacityAt(layout, scrim.top + px);
      assert.ok(alpha >= previous - 1e-9, 'monotônica px a px');
      assert.ok(alpha - previous <= 0.045, 'sem salto brusco por px');
      previous = alpha;
    }
    assert.equal(welcomeScrimOpacityAt(layout, scrim.opaqueY), 1);
  }
});

test('contraste do CTA sobre o scrim sólido a partir do topo do título', () => {
  // Do topo do título para baixo o alpha é 1.0 sobre #111111; o contraste
  // independe da arte. Título/links (ink) e termos/subtítulo (muted) ≥7:1.
  const inkContrast = contrastBetween(hexToRgb(SCRIM), hexToRgb(INK));
  const mutedContrast = contrastBetween(hexToRgb(SCRIM), hexToRgb(MUTED));
  assert.ok(inkContrast >= 7, `ink sobre scrim: ${inkContrast.toFixed(2)}`);
  assert.ok(mutedContrast >= 7, `muted sobre scrim: ${mutedContrast.toFixed(2)}`);
  // Botão primário: texto branco sobre o vermelho da marca (#C62828).
  const buttonLabel = contrastBetween(hexToRgb('#FFFFFF'), hexToRgb('#C62828'));
  assert.ok(buttonLabel >= 4.5, `rótulo do botão primário: ${buttonLabel.toFixed(2)}`);

  for (const device of DEVICES) {
    const layout = welcomeLayout({ ...device, secondaryButton: false });
    const { content, art } = layout;
    assert.equal(welcomeScrimOpacityAt(layout, content.top), 1);
    assert.equal(welcomeScrimOpacityAt(layout, content.top + content.title.lineHeight / 2), 1);
    assert.equal(
      welcomeScrimOpacityAt(
        layout,
        content.top + content.title.lineHeight + content.titleGap + content.subtitle.lineHeight / 2,
      ),
      1,
    );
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
  assert.ok(s8Local >= 0.45 && s8Local <= 0.51);
  assert.ok(s8Physical >= 0.46 && s8Physical <= 0.53);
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

test('moto g7 play com barra de 3 botões ainda cabe e fecha o fade no título', () => {
  const layout = welcomeLayout({
    width: 360,
    height: 756,
    insets: { top: 28, bottom: 48, left: 0, right: 0 },
    secondaryButton: false,
  });
  assert.ok(layout.content.title.fontSize >= 46);
  assert.ok(layout.content.top >= layout.content.paddingTop);
  assert.ok(layout.content.bottom <= layout.height - 48);
  assert.ok(
    layout.scrim.lead >= WELCOME_SCRIM_FADE_MIN && layout.scrim.lead <= WELCOME_SCRIM_FADE_MAX,
  );
  assert.equal(welcomeScrimOpacityAt(layout, layout.content.top), 1);
});

test('fade desce até o fim das letras/ombro e termina em preto sólido no topo do título', () => {
  // Na arte auth.webp a borda inferior das letras grandes/ombro fica a ~55%
  // da altura da imagem.
  const LETTER_BOTTOM_ART_FRACTION = 0.55;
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
    const { scrim, content, art } = layout;
    const localFraction = scrim.top / layout.height;
    const physicalFraction = (insets.top + scrim.top) / height;
    // Topo do scrim descido até o fim das letras/ombro (~45–51% local).
    assert.ok(
      localFraction >= 0.45 && localFraction <= 0.51,
      `${name}: scrimTop local em ${(localFraction * 100).toFixed(1)}%`,
    );
    assert.ok(
      physicalFraction >= 0.46 && physicalFraction <= 0.53,
      `${name}: scrimTop físico em ${(physicalFraction * 100).toFixed(1)}%`,
    );
    assert.ok(
      scrim.lead >= WELCOME_SCRIM_FADE_MIN && scrim.lead <= WELCOME_SCRIM_FADE_MAX,
      `${name}: rampa de ${scrim.lead} px`,
    );
    // O scrim não começa antes de ~50% da arte (ficou abaixo do ombro).
    assert.ok(
      scrim.top >= art.top + art.height * 0.5,
      `${name}: scrim começa em ${(((scrim.top - art.top) / art.height) * 100).toFixed(1)}% da arte`,
    );
    // Alpha 0 do topo até o início do fade (letras, cabeça, ombros e logo).
    for (const y of [0, layout.logo.bottom, art.top + art.height * 0.4, scrim.top]) {
      assert.equal(welcomeScrimOpacityAt(layout, y), 0, `${name}: arte limpa em y=${y}`);
    }
    const letterBottomY = art.top + art.height * LETTER_BOTTOM_ART_FRACTION;
    // Com o fade mais baixo, a borda principal das letras fica no/logo acima
    // do início do scrim (alpha 0 ou só um leve véu), nunca sob véu forte.
    const alphaAtLetters = welcomeScrimOpacityAt(layout, letterBottomY);
    assert.ok(
      alphaAtLetters <= 0.3,
      `${name}: alpha na borda das letras ${alphaAtLetters.toFixed(2)}`,
    );
    assert.ok(letterBottomY < content.top, `${name}: letras terminam antes do título`);
    // Do topo do título para baixo, preto sólido.
    assert.equal(welcomeScrimOpacityAt(layout, content.top), 1, `${name}: alpha 1 no título`);
    assert.equal(
      welcomeScrimOpacityAt(layout, content.top + content.title.lineHeight / 2),
      1,
      `${name}: alpha 1 no meio do título`,
    );
    assert.equal(welcomeScrimOpacityAt(layout, content.bottom), 1);
  }
});

test('em tela alta (412x915) as letras terminam antes do scrim e o fade fecha no título', () => {
  const layout = welcomeLayout({
    width: 412,
    height: 915,
    insets: NOTCHED,
    secondaryButton: false,
  });
  const letterBottomY = layout.art.top + layout.art.height * 0.55;
  assert.ok(letterBottomY < layout.scrim.top, 'arte intocada até o início do scrim');
  assert.equal(welcomeScrimOpacityAt(layout, letterBottomY), 0);
  assert.equal(welcomeScrimOpacityAt(layout, layout.content.top), 1);
  assert.ok(
    layout.scrim.lead >= WELCOME_SCRIM_FADE_MIN && layout.scrim.lead <= WELCOME_SCRIM_FADE_MAX,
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
