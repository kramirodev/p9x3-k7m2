import assert from 'node:assert/strict';
import test from 'node:test';

import {
  HOME_SLIDER_DWELL_MS,
  HOME_SLIDER_FADE_MS,
  HOME_SLIDER_REVEAL_MS,
  HOME_SLIDER_SLIDES,
  HOME_SLIDER_SLIDE_MS,
  homeSliderDotIndex,
  homeSliderNextSlot,
  homeSliderPlan,
  homeSliderSlotCount,
  homeSliderSlideAt,
} from './homeSliderModel.ts';

test('slider da Home usa conteúdo real do app, sem repetir id e sem recurso inventado', () => {
  assert.ok(HOME_SLIDER_SLIDES.length >= 3);
  assert.equal(
    new Set(HOME_SLIDER_SLIDES.map((slide) => slide.id)).size,
    HOME_SLIDER_SLIDES.length,
  );
  for (const slide of HOME_SLIDER_SLIDES) {
    assert.ok(slide.kicker.trim().length > 0);
    assert.ok(slide.title.trim().length > 0);
    assert.ok(slide.body.trim().length > 0);
    assert.ok(slide.body.length <= 100, `texto longo demais no slide ${slide.id}`);
    assert.equal(/em breve|em implantação|em desenvolvimento/i.test(slide.body), false);
  }
  assert.deepEqual(
    HOME_SLIDER_SLIDES.map((slide) => slide.id),
    ['queue', 'season', 'pass', 'lobby'],
  );
});

test('plano normal anima e respeita o teto de 320 ms e o dwell do skeleton', () => {
  const plan = homeSliderPlan(false);
  assert.equal(plan.animate, true);
  assert.equal(plan.autoAdvance, true);
  assert.equal(plan.revealMs, HOME_SLIDER_REVEAL_MS);
  assert.equal(plan.revealMs, 120);
  assert.ok(plan.slideMs > 0 && plan.slideMs <= 320);
  assert.ok(plan.fadeMs > 0 && plan.fadeMs <= 320);
  assert.ok(plan.dwellMs >= 2400 && plan.dwellMs <= 6000);
  assert.equal(plan.dwellMs, HOME_SLIDER_DWELL_MS);
  assert.equal(plan.fadeMs, HOME_SLIDER_FADE_MS);
  assert.equal(plan.slideMs, HOME_SLIDER_SLIDE_MS);
  assert.ok(plan.shift > 0 && plan.shift <= 24);
});

test('com redução de movimento o slider não avança sozinho nem desliza', () => {
  const plan = homeSliderPlan(true);
  assert.equal(plan.animate, false);
  assert.equal(plan.autoAdvance, false);
  assert.equal(plan.slideMs, 0);
  assert.equal(plan.fadeMs, 0);
  assert.equal(plan.dwellMs, 0);
  assert.equal(plan.shift, 0);
});

test('trilha tem clone do primeiro slide para fechar o loop sem saltar', () => {
  assert.equal(homeSliderSlotCount(4), 5);
  assert.equal(homeSliderSlotCount(1), 1);
  assert.equal(homeSliderSlotCount(0), 0);
  assert.equal(homeSliderSlideAt(0, 4), 0);
  assert.equal(homeSliderSlideAt(3, 4), 3);
  assert.equal(homeSliderSlideAt(4, 4), 0);
  assert.equal(homeSliderDotIndex(4, 4), 0);
  assert.equal(homeSliderNextSlot(0, 4), 1);
  assert.equal(homeSliderNextSlot(3, 4), 4);
  assert.equal(homeSliderNextSlot(4, 4), 0);
  assert.equal(homeSliderNextSlot(0, 1), 0);
});
