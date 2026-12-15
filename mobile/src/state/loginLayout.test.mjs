import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  WELCOME_GUTTER,
  WELCOME_LOGO_TOP_GAP,
  WELCOME_SCRIM_LEAD,
  WELCOME_SCRIM_OPAQUE_OFFSET,
  WELCOME_SCRIM_STOPS,
  WELCOME_WORDMARK,
  WELCOME_WORDMARK_BASE,
  WELCOME_WORDMARK_PERIOD,
  welcomeLayout,
  welcomeScrimOpacityAt,
} from './loginLayout.ts';

const INK = '#F5F5F7';
const MUTED = '#D4D4D8';
const SCRIM = '#111111';
const SCRIM_RGB = hexToRgb(SCRIM);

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

/** Pixels da arte (cinza sRGB 0-255) escurecidos pelo scrim até o alpha dado. */
function blendArtWithScrim(artGray, alpha) {
  return [artGray, artGray, artGray].map(
    (value, index) => value * (1 - alpha) + SCRIM_RGB[index] * alpha,
  );
}

/** Contraste de um texto sobre a arte real escurecida pelo scrim. */
function contrastOnArt(artGray, alpha, color = INK) {
  return contrastBetween(blendArtWithScrim(artGray, alpha), hexToRgb(color));
}

/** Botão secundário: texto claro sobre rgba(245,245,247,0.14) por cima da arte. */
function contrastOnSecondaryButton(artGray, alpha) {
  const under = blendArtWithScrim(artGray, alpha);
  const overlay = [245, 245, 247].map((value, index) => under[index] * 0.86 + value * 0.14);
  return contrastBetween(overlay, hexToRgb(INK));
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
 * Luminância (canal L, sRGB 0-255) dos pixels reais de `auth.webp` (603x1080)
 * atrás de cada faixa de texto, medida mapeando a caixa de título, subtítulo,
 * botão, termos e links da geometria de `welcomeLayout` (1 botão, config de
 * produção do beta) para as coordenadas da imagem. `p95` é conservador; em
 * S8/moto com 3 botões a caixa proxy do título ainda inclui as pontas
 * inferiores das letras gigantes nas laterais (por isso a checagem do título
 * usa p90 nesses dois casos e também p95 nos demais).
 */
const REAL_ART_LUMINANCE = [
  {
    name: 'S8 gesto',
    width: 360,
    height: 740,
    insets: GESTURE,
    titleP90: 52,
    titleP95: 99,
    subtitleP95: 24,
    buttonP95: 6,
    termsP95: 9,
    linksP95: 2,
    assertTitleP95: true,
  },
  {
    name: 'S8 3 botões',
    width: 360,
    height: 740,
    insets: { top: 24, bottom: 48, left: 0, right: 0 },
    titleP90: 95,
    titleP95: 206,
    subtitleP95: 33,
    buttonP95: 8,
    termsP95: 12,
    linksP95: 3,
    assertTitleP95: false,
  },
  {
    name: 'moto g7 play gesto',
    width: 360,
    height: 756,
    insets: GESTURE,
    titleP90: 48,
    titleP95: 59,
    subtitleP95: 22,
    buttonP95: 6,
    termsP95: 9,
    linksP95: 2,
    assertTitleP95: true,
  },
  {
    name: 'moto g7 play 3 botões',
    width: 360,
    height: 756,
    insets: { top: 28, bottom: 48, left: 0, right: 0 },
    titleP90: 93,
    titleP95: 206,
    subtitleP95: 33,
    buttonP95: 8,
    termsP95: 12,
    linksP95: 3,
    assertTitleP95: false,
  },
  {
    name: '360x640 gesto',
    width: 360,
    height: 640,
    insets: GESTURE,
    titleP90: 51,
    titleP95: 105,
    subtitleP95: 24,
    buttonP95: 6,
    termsP95: 10,
    linksP95: 2,
    assertTitleP95: true,
  },
  {
    name: '360x800',
    width: 360,
    height: 800,
    insets: { top: 24, bottom: 24, left: 0, right: 0 },
    titleP90: 42,
    titleP95: 45,
    subtitleP95: 19,
    buttonP95: 5,
    termsP95: 9,
    linksP95: 2,
    assertTitleP95: true,
  },
  {
    name: '412x915 com notch',
    width: 412,
    height: 915,
    insets: NOTCHED,
    titleP90: 19,
    titleP95: 21,
    subtitleP95: 8,
    buttonP95: 6,
    termsP95: 6,
    linksP95: 2,
    assertTitleP95: true,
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
      assert.ok(artBottomOf(layout) < height, 'base da arte escondida pelo scrim/fundo');

      // Scrim só na base: posição aprovada (~20 px acima do CTA, abaixo do ombro).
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
      // Rampa suave: começa perto de zero e cresce sem degrau.
      assert.ok(welcomeScrimOpacityAt(layout, scrim.top + scrim.height * 0.05) <= 0.08);
      assert.ok(welcomeScrimOpacityAt(layout, scrim.top + scrim.height * 0.1) <= 0.15);
      const halfLead = scrim.top + (content.top - scrim.top) / 2;
      assert.ok(welcomeScrimOpacityAt(layout, halfLead) <= 0.05);
      const titleTop = content.top;
      const titleMid = content.top + content.title.lineHeight / 2;
      const subtitleTop = content.top + content.title.lineHeight + content.titleGap;
      const termsTop =
        subtitleTop +
        content.subtitle.lineHeight * 2 +
        content.gap +
        content.buttons.primaryHeight +
        content.gap;
      const linksTop = termsTop + content.terms.lineHeight * 2 + content.gap;
      assert.ok(welcomeScrimOpacityAt(layout, titleTop) >= 0.05);
      assert.ok(welcomeScrimOpacityAt(layout, titleTop) <= 0.1);
      assert.ok(welcomeScrimOpacityAt(layout, titleMid) >= 0.11);
      assert.ok(welcomeScrimOpacityAt(layout, titleMid) <= 0.17);
      assert.ok(welcomeScrimOpacityAt(layout, subtitleTop) >= 0.16);
      assert.ok(welcomeScrimOpacityAt(layout, subtitleTop) <= 0.3);
      assert.ok(welcomeScrimOpacityAt(layout, termsTop) >= 0.55);
      assert.ok(welcomeScrimOpacityAt(layout, termsTop) <= 0.78);
      assert.ok(welcomeScrimOpacityAt(layout, linksTop) >= 0.7);
      assert.ok(welcomeScrimOpacityAt(layout, linksTop) < 1);
      // Crescimento monotônico ao longo do bloco.
      assert.ok(
        welcomeScrimOpacityAt(layout, subtitleTop) > welcomeScrimOpacityAt(layout, titleTop),
      );
      assert.ok(
        welcomeScrimOpacityAt(layout, termsTop) > welcomeScrimOpacityAt(layout, subtitleTop),
      );
      assert.ok(welcomeScrimOpacityAt(layout, linksTop) > welcomeScrimOpacityAt(layout, termsTop));
      assert.equal(welcomeScrimOpacityAt(layout, content.bottom), 1);
      assert.ok(scrim.opaqueY <= artBottomOf(layout), 'scrim opaco antes da borda da arte');
      assert.equal(welcomeScrimOpacityAt(layout, artBottomOf(layout)), 1);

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

test('curva do scrim é suave, monotônica e sem degrau abrupto', () => {
  assert.equal(WELCOME_SCRIM_STOPS[0].offset, 0);
  assert.equal(WELCOME_SCRIM_STOPS[0].opacity, 0);
  assert.equal(WELCOME_SCRIM_STOPS.at(-1).offset, 1);
  assert.equal(WELCOME_SCRIM_STOPS.at(-1).opacity, 1);
  for (let index = 1; index < WELCOME_SCRIM_STOPS.length; index += 1) {
    const previous = WELCOME_SCRIM_STOPS[index - 1];
    const current = WELCOME_SCRIM_STOPS[index];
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
  // Amostragem de 1% em 1%: nenhum passo sobe mais que 2% de alpha.
  const layout = welcomeLayout({
    width: 360,
    height: 740,
    insets: GESTURE,
    secondaryButton: false,
  });
  let previousAlpha = 0;
  for (let step = 1; step <= 100; step += 1) {
    const y = layout.scrim.top + layout.scrim.height * (step / 100);
    const alpha = welcomeScrimOpacityAt(layout, y);
    assert.ok(alpha >= previousAlpha - 1e-9, 'curva monotônica');
    assert.ok(alpha - previousAlpha <= 0.02, `degrau em ${step}%: ${alpha - previousAlpha}`);
    previousAlpha = alpha;
  }
  assert.ok(welcomeScrimOpacityAt(layout, layout.scrim.top + layout.scrim.height * 0.05) <= 0.08);
  assert.ok(welcomeScrimOpacityAt(layout, layout.scrim.top + layout.scrim.height * 0.5) >= 0.55);
  assert.ok(welcomeScrimOpacityAt(layout, layout.scrim.top + layout.scrim.height * 0.5) <= 0.65);
  assert.equal(welcomeScrimOpacityAt(layout, layout.scrim.opaqueY), 1);
});

test('contraste do título/CTA contra os pixels reais da arte (1 botão, produção)', () => {
  for (const probe of REAL_ART_LUMINANCE) {
    const layout = welcomeLayout({
      width: probe.width,
      height: probe.height,
      insets: probe.insets,
      secondaryButton: false,
    });
    const { scrim, content } = layout;
    const alphaAt = (y) => welcomeScrimOpacityAt(layout, y);
    const titleTop = content.top;
    const titleMid = content.top + content.title.lineHeight / 2;
    const subtitleMid =
      content.top + content.title.lineHeight + content.titleGap + content.subtitle.lineHeight;
    const buttonTop =
      content.top +
      content.title.lineHeight +
      content.titleGap +
      content.subtitle.lineHeight * 2 +
      content.gap;
    const buttonMid = buttonTop + content.buttons.primaryHeight / 2;
    const termsTop = buttonTop + content.buttons.primaryHeight + content.gap;
    const termsMid = termsTop + content.terms.lineHeight;
    const linksTop = termsTop + content.terms.lineHeight * 2 + content.gap;

    // Título: ≥5.5:1 contra a faixa p90 real (e também p95 onde a caixa do
    // título cai só sobre a camisa escura, sem as pontas das letras gigantes).
    const titleTopContrast = contrastOnArt(probe.titleP90, alphaAt(titleTop), INK);
    const titleMidContrast = contrastOnArt(probe.titleP90, alphaAt(titleMid), INK);
    assert.ok(titleTopContrast >= 5.5, `${probe.name}: título topo ${titleTopContrast.toFixed(2)}`);
    assert.ok(titleMidContrast >= 5.5, `${probe.name}: título meio ${titleMidContrast.toFixed(2)}`);
    if (probe.assertTitleP95) {
      const p95Top = contrastOnArt(probe.titleP95, alphaAt(titleTop), INK);
      const p95Mid = contrastOnArt(probe.titleP95, alphaAt(titleMid), INK);
      assert.ok(p95Top >= 5.5, `${probe.name}: título p95 topo ${p95Top.toFixed(2)}`);
      assert.ok(p95Mid >= 5.5, `${probe.name}: título p95 meio ${p95Mid.toFixed(2)}`);
    }

    // Subtítulo (texto suave #D4D4D8): ≥4.5:1 contra p95 real.
    const subtitleContrast = contrastOnArt(probe.subtitleP95, alphaAt(subtitleMid), MUTED);
    assert.ok(subtitleContrast >= 4.5, `${probe.name}: subtítulo ${subtitleContrast.toFixed(2)}`);

    // Botão primário: texto branco sobre o vermelho da marca (#C62828). O
    // scrim não interfere (fundo chapado); o botão secundário translucent usa
    // texto claro sobre a arte escurecida.
    const buttonLabel = contrastBetween(hexToRgb('#FFFFFF'), hexToRgb('#C62828'));
    assert.ok(buttonLabel >= 4.5, 'rótulo do botão primário');
    const secondaryContrast = contrastOnSecondaryButton(probe.buttonP95, alphaAt(buttonMid));
    assert.ok(
      secondaryContrast >= 7,
      `${probe.name}: botão secundário ${secondaryContrast.toFixed(2)}`,
    );

    // Termos e links: ≥7:1 contra p95 real da arte já quase preta.
    const termsContrast = contrastOnArt(probe.termsP95, alphaAt(termsMid), MUTED);
    assert.ok(termsContrast >= 7, `${probe.name}: termos ${termsContrast.toFixed(2)}`);
    const loginContrast = contrastOnArt(probe.linksP95, alphaAt(linksTop), INK);
    assert.ok(loginContrast >= 7, `${probe.name}: link entrar ${loginContrast.toFixed(2)}`);
    const passkeyContrast = contrastOnArt(probe.linksP95, alphaAt(linksTop), MUTED);
    assert.ok(passkeyContrast >= 7, `${probe.name}: link passkey ${passkeyContrast.toFixed(2)}`);
    assert.ok(alphaAt(linksTop) >= 0.8);
    assert.ok(scrim.opaqueY <= artBottomOf(layout));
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
  const alphaTop = welcomeScrimOpacityAt(layout, layout.content.top);
  assert.ok(alphaTop >= 0.05 && alphaTop <= 0.09);
  assert.ok(contrastOnArt(93, alphaTop, INK) >= 5.5);
});

test('scrim só começa abaixo do ombro da arte e deixa letras/cabeça/ombros intocados', () => {
  // Na arte auth.webp a linha do ombro fica a ~55% da altura da imagem.
  const SHOULDER_ART_FRACTION = 0.55;
  const cases = [
    ['S8 gesto', 360, 740, { top: 24, bottom: 0, left: 0, right: 0 }, [0.47, 0.51]],
    ['S8 3 botões', 360, 740, { top: 24, bottom: 48, left: 0, right: 0 }, [0.46, 0.5]],
    ['moto g7 play gesto', 360, 756, { top: 24, bottom: 0, left: 0, right: 0 }, [0.48, 0.52]],
    ['moto g7 play 3 botões', 360, 756, { top: 28, bottom: 48, left: 0, right: 0 }, [0.46, 0.5]],
    ['360x640 gesto', 360, 640, { top: 24, bottom: 0, left: 0, right: 0 }, [0.45, 0.5]],
    ['360x800', 360, 800, { top: 24, bottom: 24, left: 0, right: 0 }, [0.51, 0.55]],
  ];
  for (const [name, width, height, insets, [minFraction, maxFraction]] of cases) {
    const layout = welcomeLayout({ width, height, insets, secondaryButton: false });
    const shoulderY = layout.art.top + layout.art.height * SHOULDER_ART_FRACTION;
    const scrimFraction = layout.scrim.top / layout.height;
    assert.ok(
      scrimFraction >= minFraction && scrimFraction <= maxFraction,
      `${name}: scrimTop em ${(scrimFraction * 100).toFixed(1)}% da altura local`,
    );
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
    assert.equal(layout.content.top - layout.scrim.top, WELCOME_SCRIM_LEAD);
    const alphaTop = welcomeScrimOpacityAt(layout, layout.content.top);
    const alphaMid = welcomeScrimOpacityAt(
      layout,
      layout.content.top + layout.content.title.lineHeight / 2,
    );
    // Rampa suave: o título recebe só um véu leve (a arte já é escura ali).
    assert.ok(alphaTop >= 0.05 && alphaTop <= 0.09, `${name}: alpha no topo do título`);
    assert.ok(alphaMid >= 0.12 && alphaMid <= 0.16, `${name}: alpha no meio do título`);
    const half = layout.scrim.top + layout.scrim.height * 0.5;
    const alphaHalf = welcomeScrimOpacityAt(layout, half);
    assert.ok(alphaHalf >= 0.57 && alphaHalf <= 0.67, `${name}: alpha no meio do scrim`);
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
