import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(new URL('../screens/explore.tsx', import.meta.url), 'utf8');

function segment(label) {
  const segments = [...source.matchAll(/<SegBtn\b[\s\S]*?<\/SegBtn>/g)].map((match) => match[0]);
  const match = segments.find((block) => new RegExp(`>\\s*${label}\\s*</SegBtn>`).test(block));
  assert.ok(match, `segmento ${label} ausente`);
  return match;
}

test('Explorar mantém os três segmentos e desbloqueia Quadras', () => {
  assert.match(segment('Lobbies'), /on=\{segment === 'lobbies'\}/);
  const quadras = segment('Quadras');
  assert.match(quadras, /on=\{segment === 'quadras'\}/);
  assert.doesNotMatch(quadras, /disabled|lock|Em breve/i);
  assert.match(segment('Rede'), /on=\{segment === 'rede'\}/);
});

test('Segmento Quadras monta a tela Venues existente e preserva o estado', () => {
  assert.match(source, /import\s*\{\s*Venues\s*\}\s*from\s*'\.\/venues';/);
  assert.match(source, /setVenuesMounted\(true\)/);
  assert.match(source, /<Venues\s+onOpenNetwork=\{openNetwork\}\s*\/>/);
  assert.match(source, /display:\s*segment === 'quadras' \? 'flex' : 'none'/);
  assert.doesNotMatch(source, /accessibilityState=\{\{\s*disabled:\s*true/);
});

test('Ver rede de quadras troca para o segmento Rede sem push e a troca anima', () => {
  assert.match(source, /setSegment\('rede'\)/);
  assert.match(source, /<Appear\s+trigger=\{segment === 'quadras' \? 'quadras' : null\}/);
  assert.match(source, /<Appear\s+trigger=\{segment === 'rede' \? 'rede' : null\}/);
});

test('Explorar não mantém cadeado, sheet ou cópia de "Em breve" para Quadras', () => {
  assert.doesNotMatch(source, /LockedQuadrasSegment|VenuesSoonSheet|SoonFooter|Quadras em breve/);
  assert.doesNotMatch(source, /A lista de quadras está sendo preparada/);
  assert.doesNotMatch(source, /Em breve/);
});
