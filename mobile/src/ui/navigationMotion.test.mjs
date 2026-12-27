import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  layerMotion,
  layerRanges,
  layerRole,
  shouldResetPageScroll,
  transitionPlan,
} from './navigationMotion.ts';

test('push anima em medium/enter; pop sai em exit/exit; aba usa fade em base', () => {
  assert.deepEqual(transitionPlan('push', 'enter', false), {
    animated: true,
    durationToken: 'medium',
    easingToken: 'enter',
  });
  assert.deepEqual(transitionPlan('pop', 'exit', false), {
    animated: true,
    durationToken: 'exit',
    easingToken: 'exit',
  });
  assert.deepEqual(transitionPlan('tab', 'enter', false), {
    animated: true,
    durationToken: 'base',
    easingToken: 'enter',
  });
});

test('reduced motion e idle desligam a animação (troca direta)', () => {
  for (const motion of ['push', 'pop', 'tab']) {
    for (const phase of ['enter', 'exit']) {
      const plan = transitionPlan(motion, phase, true);
      assert.equal(plan.animated, false);
      assert.equal(plan.durationToken, 'instant');
      assert.equal(layerRole(1, 2, phase, motion, true), 'static');
    }
  }
  assert.equal(transitionPlan('push', 'idle', false).animated, false);
  assert.equal(layerRole(0, 1, 'idle', 'push'), 'static');
});

test('push: topo entra pela direita e a tela de baixo sai para a esquerda', () => {
  assert.equal(layerRole(1, 2, 'enter', 'push'), 'incoming');
  assert.equal(layerRole(0, 2, 'enter', 'push'), 'covered');
  assert.equal(layerRole(0, 3, 'enter', 'push'), 'static');

  const incoming = layerMotion('incoming');
  assert.deepEqual(incoming.translateX, [1, 0]);
  assert.ok(incoming.opacity[0] < incoming.opacity[1]);

  const covered = layerMotion('covered');
  assert.deepEqual(covered.translateX, [0, -0.22]);
  assert.ok(covered.translateX[1] < covered.translateX[0]);
});

test('pop: topo sai pela direita e a tela de baixo volta pela esquerda', () => {
  assert.equal(layerRole(1, 2, 'exit', 'pop'), 'outgoing');
  assert.equal(layerRole(0, 2, 'exit', 'pop'), 'revealed');
  assert.equal(layerRole(0, 3, 'exit', 'pop'), 'static');

  const outgoing = layerMotion('outgoing');
  assert.deepEqual(outgoing.translateX, [0, 1]);
  const revealed = layerMotion('revealed');
  assert.deepEqual(revealed.translateX, [-0.22, 0]);
  assert.ok(revealed.opacity[0] < revealed.opacity[1]);
});

test('pop para rota existente revela o destino vindo da esquerda (Q-194)', () => {
  // Depois de cortar a pilha para a tela de destino (ex.: fila no passo 4),
  // a fase `enter` do pop anima só o topo como `revealed`; as demais ficam paradas.
  assert.equal(layerRole(1, 2, 'enter', 'pop'), 'revealed');
  assert.equal(layerRole(0, 2, 'enter', 'pop'), 'static');
  assert.equal(layerRole(2, 3, 'enter', 'pop'), 'revealed');
});

test('toda camada animada tem faixas explícitas; estática zera transform e opacidade (Q-194)', () => {
  assert.deepEqual(layerRanges('static'), { translateX: [0, 0], opacity: [1, 1] });
  assert.deepEqual(layerRanges('covered'), { translateX: [0, -0.22], opacity: [1, 0.9] });
  assert.deepEqual(layerRanges('revealed'), { translateX: [-0.22, 0], opacity: [0.88, 1] });
  assert.deepEqual(layerRanges('fade'), { translateX: [0, 0], opacity: [0, 1] });

  // O Shell sempre passa opacity/transform interpoladas (nunca remove as props
  // nativas ao virar estática), para não deixar transform preso na tela.
  const app = readFileSync(new URL('../../App.tsx', import.meta.url), 'utf8');
  assert.match(app, /const ranges = layerRanges\(role\)/);
  assert.match(app, /opacity: anim\.interpolate/);
  assert.match(app, /translateX: anim\.interpolate/);
  assert.doesNotMatch(app, /layerMotion\(/);

  // O CEP volta para a fila existente (passo 4) e só abre casual sem fila na pilha.
  const regionCep = readFileSync(new URL('../screens/regionCep.tsx', import.meta.url), 'utf8');
  assert.match(
    regionCep,
    /if \(!nav\.popTo\('queue'\)\) \{\s*nav\.go\('queue', \{ mode: 'casual' \}\);/,
  );
});

test('aba faz fade só no topo, sem deslizar', () => {
  assert.equal(layerRole(1, 2, 'enter', 'tab'), 'fade');
  assert.equal(layerRole(0, 2, 'enter', 'tab'), 'static');
  const fade = layerMotion('fade');
  assert.equal(fade.translateX, undefined);
  assert.deepEqual(fade.opacity, [0, 1]);
});

test('rolagem só zera quando a tela está coberta e a transição acabou', () => {
  // Tela ativa (inclusive durante refresh de dados): nunca zera.
  assert.equal(shouldResetPageScroll(true, false, 640), false);
  assert.equal(shouldResetPageScroll(true, true, 640), false);
  // Push em curso: a tela de baixo ainda aparece, não pode pular.
  assert.equal(shouldResetPageScroll(false, true, 640), false);
  // Coberta e parada: volta para o topo escondida para o pop revelar no topo.
  assert.equal(shouldResetPageScroll(false, false, 640), true);
  // Já no topo: não precisa chamar scrollTo.
  assert.equal(shouldResetPageScroll(false, false, 0), false);
});
