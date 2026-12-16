import assert from 'node:assert/strict';
import test from 'node:test';

import { skeletonTransitionPlan, trackSkeletonRows } from './skeletonModel.ts';

test('crossfade do skeleton é curto e vira troca direta com redução de movimento', () => {
  const normal = skeletonTransitionPlan(false);
  assert.equal(normal.animate, true);
  assert.ok(normal.durationMs > 0 && normal.durationMs <= 320);
  assert.deepEqual(skeletonTransitionPlan(true), { animate: false, durationMs: 0 });
});

test('linhas do skeleton da trilha alternam lados e têm marcos como a trilha real', () => {
  const rows = trackSkeletonRows(10);
  assert.equal(rows.length, 10);
  assert.equal(rows[0].side, 'left');
  assert.equal(rows[1].side, 'right');
  assert.equal(rows[2].side, 'left');
  assert.equal(
    rows.every((row) => row.side === 'left' || row.side === 'right'),
    true,
  );
  assert.deepEqual(
    rows.filter((row) => row.milestone).map((row) => row.level),
    [4, 9],
  );
  assert.equal(trackSkeletonRows(0).length, 0);
  assert.equal(trackSkeletonRows(99).length, 30);
});
