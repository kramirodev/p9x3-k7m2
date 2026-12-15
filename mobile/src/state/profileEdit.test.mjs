import assert from 'node:assert/strict';
import test from 'node:test';

import {
  canEditProfileCard,
  initialMainFormatId,
  mainFormatToSubmit,
  selectedCardThemeId,
} from './profileEdit.ts';

test('só o card do próprio perfil abre a edição', () => {
  assert.equal(canEditProfileCard('own'), true);
  assert.equal(canEditProfileCard('shared'), false);
});

test('tema do card usa o atual quando existe e cai no fallback quando não', () => {
  const choices = [{ id: 'noite-quadra' }, { id: 'sem-arte' }];
  assert.equal(selectedCardThemeId('noite-quadra', choices, 'sem-arte'), 'noite-quadra');
  assert.equal(selectedCardThemeId('tema-removido', choices, 'sem-arte'), 'sem-arte');
  assert.equal(selectedCardThemeId(null, choices, 'sem-arte'), 'sem-arte');
  assert.equal(selectedCardThemeId(undefined, [], 'sem-arte'), 'sem-arte');
});

test('esporte principal inicial só marca um formato presente nas modalidades', () => {
  const choices = [{ format_id: 'futebol' }, { format_id: 'volei' }];
  assert.equal(initialMainFormatId('volei', choices), 'volei');
  assert.equal(initialMainFormatId('basquete', choices), null);
  assert.equal(initialMainFormatId(null, choices), null);
  assert.equal(initialMainFormatId(undefined, choices), null);
  assert.equal(initialMainFormatId('volei', []), null);
});

test('só envia esporte principal quando a seleção válida muda', () => {
  const choices = [{ format_id: 'futebol' }, { format_id: 'volei' }];
  assert.equal(mainFormatToSubmit('futebol', 'volei', choices), 'volei');
  assert.equal(mainFormatToSubmit('futebol', 'futebol', choices), null);
  assert.equal(mainFormatToSubmit(null, 'futebol', choices), 'futebol');
  assert.equal(mainFormatToSubmit('removido', 'futebol', choices), 'futebol');
  assert.equal(mainFormatToSubmit('futebol', 'removido', choices), null);
  assert.equal(mainFormatToSubmit('futebol', null, choices), null);
  assert.equal(mainFormatToSubmit(null, 'futebol', []), null);
});
