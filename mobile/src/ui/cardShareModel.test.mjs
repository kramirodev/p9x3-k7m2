import assert from 'node:assert/strict';
import test from 'node:test';

import {
  CARD_SHARE_MESSAGES,
  SHARE_IMAGE_HEIGHT,
  SHARE_IMAGE_WIDTH,
  STORY_IMAGE_HEIGHT,
  STORY_IMAGE_WIDTH,
  cardShareActionState,
  cardShareSaveErrorStatus,
  captureOutputSize,
  capturedFileUri,
  sharePreviewWidth,
} from './cardShareModel.ts';

test('dimensões fixas de saída: feed 4:5 e story 9:16', () => {
  assert.equal(SHARE_IMAGE_WIDTH, 1080);
  assert.equal(SHARE_IMAGE_HEIGHT, 1350);
  assert.equal(STORY_IMAGE_WIDTH, 1080);
  assert.equal(STORY_IMAGE_HEIGHT, 1920);
  assert.equal(SHARE_IMAGE_WIDTH / SHARE_IMAGE_HEIGHT, 4 / 5);
  assert.equal(STORY_IMAGE_WIDTH / STORY_IMAGE_HEIGHT, 9 / 16);
});

test('URI capturada vira file:// uma única vez', () => {
  assert.equal(capturedFileUri('/data/cache/a.png'), 'file:///data/cache/a.png');
  assert.equal(capturedFileUri('file:///data/cache/a.png'), 'file:///data/cache/a.png');
  assert.equal(capturedFileUri('  /tmp/a.png  '), 'file:///tmp/a.png');
});

test('tamanho de captura usa pixels no Android e divide pelo PixelRatio no iOS', () => {
  assert.deepEqual(captureOutputSize(1080, 1350, 2, 'android'), { width: 1080, height: 1350 });
  assert.deepEqual(captureOutputSize(1080, 1920, 3, 'ios'), { width: 360, height: 640 });
  assert.deepEqual(captureOutputSize(1080, 1350, 0, 'ios'), { width: 1080, height: 1350 });
  assert.deepEqual(captureOutputSize(0, -1, 2, 'android'), { width: 1080, height: 1350 });
});

test('prévia cabe em 360×756 sem encostar no gutter de 20', () => {
  const width = sharePreviewWidth({ windowWidth: 360, windowHeight: 756 });
  assert.ok(width >= 150 && width <= 220, `largura ${width}`);
  assert.ok(width <= 360 - 40, 'respeita 20 de cada lado');
  const height = Math.round((width * 5) / 4);
  assert.ok(height <= 756 * 0.92, 'prévia cabe na altura máxima do sheet');
});

test('prévia encolhe em tela baixa e nunca passa do gutter', () => {
  const short = sharePreviewWidth({ windowWidth: 320, windowHeight: 480 });
  assert.ok(short >= 150 && short <= 220);
  assert.ok(short <= 320 - 40);
  const narrow = sharePreviewWidth({ windowWidth: 180, windowHeight: 756 });
  assert.equal(narrow, 150);
  const fallback = sharePreviewWidth({ windowWidth: 360, windowHeight: 756 });
  assert.equal(fallback, 220);
});

test('ações bloqueiam duplo toque e mostram progresso no botão ativo', () => {
  const idle = cardShareActionState({ busy: null });
  assert.deepEqual(idle, {
    disabled: false,
    saveBusy: false,
    feedBusy: false,
    storyBusy: false,
    storyLabel: 'Story 9:16',
  });
  const story = cardShareActionState({ busy: 'story' });
  assert.equal(story.disabled, true);
  assert.equal(story.storyBusy, true);
  assert.equal(story.storyLabel, 'Gerando story…');
  const save = cardShareActionState({ busy: 'save' });
  assert.equal(save.disabled, true);
  assert.equal(save.saveBusy, true);
  assert.equal(save.feedBusy, false);
});

test('falha ao salvar vira mensagem clara sem código cru', () => {
  assert.deepEqual(cardShareSaveErrorStatus({ code: 'ERR_PERMISSION', message: 'denied' }), {
    text: CARD_SHARE_MESSAGES.savePermissionDenied,
    kind: 'error',
  });
  assert.deepEqual(
    cardShareSaveErrorStatus(new Error('Missing WRITE_EXTERNAL_STORAGE permission')),
    {
      text: CARD_SHARE_MESSAGES.savePermissionDenied,
      kind: 'error',
    },
  );
  assert.deepEqual(cardShareSaveErrorStatus(new Error('MediaLibrary unavailable')), {
    text: CARD_SHARE_MESSAGES.saveUnavailable,
    kind: 'error',
  });
  const generic = cardShareSaveErrorStatus(new Error('boom'));
  assert.deepEqual(generic, { text: CARD_SHARE_MESSAGES.saveFailed, kind: 'error' });
  assert.equal(generic.text.includes('boom'), false);
  assert.equal(cardShareSaveErrorStatus(null).kind, 'error');
});
