import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  LEGAL_EFFECTIVE_DATE,
  LEGAL_VERSION,
  PRIVACY_NOTICE,
  PRIVACY_NOTICE_SHORT,
  PRIVACY_POLICY,
  TERMS_OF_USE,
} from './documents.ts';
import {
  LEGAL_CONSENT_COPY,
  LEGAL_DOC_ORDER,
  LEGAL_DOCS,
  LEGAL_EFFECTIVE_LABEL,
  LEGAL_LINK_LABELS,
  LEGAL_VERSION_LABEL,
  getLegalDocument,
  parseLegalDocument,
  selectLegalDocument,
} from './presentation.ts';

function normalizeMarkdown(source) {
  return source
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((raw) => {
      let line = raw.replace(/^>\s?/, '');
      const heading = line.match(/^#+\s+(.*)$/);
      if (heading) {
        line = heading[1].toUpperCase();
      }
      return line.replace(/\*\*/g, '').replace(/`/g, '').trim();
    })
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function normalizeEmbedded(source) {
  return source
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function markdownFile(name) {
  return new URL(`../../../docs/legal/${name}`, import.meta.url);
}

test('versão, vigência e aviso curto embarcados', () => {
  assert.equal(LEGAL_VERSION, '2026-12-15');
  assert.equal(LEGAL_EFFECTIVE_DATE, '15 de dezembro de 2026');
  assert.equal(LEGAL_VERSION_LABEL, 'v2026-12-15');
  assert.equal(LEGAL_EFFECTIVE_LABEL, 'Vigência: 15 de dezembro de 2026');
  for (const content of [TERMS_OF_USE, PRIVACY_POLICY]) {
    assert.match(content, new RegExp(`^Versão: ${LEGAL_VERSION}$`, 'm'));
    assert.match(content, new RegExp(`^Data de vigência: ${LEGAL_EFFECTIVE_DATE}$`, 'm'));
  }
  assert.match(PRIVACY_NOTICE, new RegExp(`^Versão: ${LEGAL_VERSION}$`, 'm'));
  assert.ok(PRIVACY_NOTICE_SHORT.length > 100);
  assert.match(PRIVACY_NOTICE_SHORT, /LGPD/);
});

test('títulos, seções-chave e pendências preservadas nos três documentos', () => {
  const required = [
    [
      TERMS_OF_USE,
      [
        'TERMOS DE USO DO JOGA',
        'INFORMAÇÕES DO OPERADOR — PENDENTES DE DEFINIÇÃO',
        'PENDENTE DE DEFINIÇÃO',
        '1. OBJETO E NATUREZA DA PLATAFORMA',
        '3. ACEITAÇÃO, VIGÊNCIA E REQUISITOS DE USO',
        '7. QUADRAS, ESTABELECIMENTOS E RESERVAS',
        '8. INGRESSOS, PASSES E OPERAÇÕES FINANCEIRAS',
        '14. DISPOSIÇÕES FINAIS',
      ],
    ],
    [
      PRIVACY_POLICY,
      [
        'POLÍTICA DE PRIVACIDADE DO JOGA',
        'INFORMAÇÕES DO CONTROLADOR E DO ENCARREGADO — PENDENTES DE DEFINIÇÃO',
        'PENDENTE DE DEFINIÇÃO',
        '5. GEOLOCALIZAÇÃO',
        '11. CRIANÇAS E ADOLESCENTES',
        '12. DIREITOS DOS TITULARES E COMO EXERCÊ-LOS',
        '14. CONTATO',
      ],
    ],
    [
      PRIVACY_NOTICE,
      [
        'AVISO DE PRIVACIDADE DO JOGA',
        'O QUE O JOGA COLETA E PARA QUE USA',
        'SEUS DIREITOS',
        'CRIANÇAS E ADOLESCENTES',
        'CONTATO E VERSÃO COMPLETA',
      ],
    ],
  ];
  for (const [content, markers] of required) {
    for (const marker of markers) {
      assert.ok(content.includes(marker), `marcador ausente: ${marker}`);
    }
  }
});

const PARITY_DOCS = [
  ['TERMOS_DE_USO.md', TERMS_OF_USE],
  ['POLITICA_DE_PRIVACIDADE.md', PRIVACY_POLICY],
  ['AVISO_DE_PRIVACIDADE.md', PRIVACY_NOTICE],
];

for (const [name, embedded] of PARITY_DOCS) {
  test(`paridade normalizada entre docs/legal/${name} e documents.ts`, () => {
    const markdown = readFileSync(markdownFile(name), 'utf8');
    assert.equal(normalizeEmbedded(embedded), normalizeMarkdown(markdown));
  });
}

test('seleção do documento pela rota terms', () => {
  assert.equal(selectLegalDocument('terms'), 'terms');
  assert.equal(selectLegalDocument('privacy'), 'privacy');
  assert.equal(selectLegalDocument('notice'), 'notice');
  assert.equal(selectLegalDocument(undefined), 'terms');
  assert.equal(selectLegalDocument(null), 'terms');
  assert.equal(selectLegalDocument('desconhecido'), 'terms');
  assert.equal(getLegalDocument('privacy').content, PRIVACY_POLICY);
  assert.equal(getLegalDocument('notice').title, 'Aviso de privacidade');
  assert.equal(getLegalDocument('terms').title, 'Termos de uso');
  assert.deepEqual([...LEGAL_DOC_ORDER], ['terms', 'privacy', 'notice']);
  for (const key of LEGAL_DOC_ORDER) {
    assert.equal(LEGAL_DOCS[key].key, key);
    assert.ok(LEGAL_LINK_LABELS[key].length > 0);
  }
});

test('parser quebra os documentos em blocos legíveis', () => {
  const expectations = [
    [TERMS_OF_USE, 'TERMOS DE USO DO JOGA', 15],
    [PRIVACY_POLICY, 'POLÍTICA DE PRIVACIDADE DO JOGA', 15],
    [PRIVACY_NOTICE, 'AVISO DE PRIVACIDADE DO JOGA', 4],
  ];
  for (const [content, title, headings] of expectations) {
    const blocks = parseLegalDocument(content);
    assert.ok(blocks.length > 10);
    assert.equal(blocks[0].kind, 'title');
    assert.equal(blocks[0].text, title);
    assert.equal(blocks.filter((block) => block.kind === 'heading').length, headings);
    for (const block of blocks) {
      assert.ok(block.text.trim().length > 0);
      assert.ok(!block.text.includes('\n'));
    }
  }

  const terms = parseLegalDocument(TERMS_OF_USE);
  assert.ok(
    terms.some(
      (block) =>
        block.kind === 'heading' && block.text === '7. QUADRAS, ESTABELECIMENTOS E RESERVAS',
    ),
  );
  assert.ok(
    terms.some((block) => block.kind === 'bullet' && block.text.startsWith('JOGA, Plataforma')),
  );
  assert.ok(
    terms.some((block) => block.kind === 'item' && block.text.startsWith('a) criar conta')),
  );

  const privacy = parseLegalDocument(PRIVACY_POLICY);
  const head = privacy.find((block) => block.kind === 'table-head');
  assert.deepEqual(head?.cells, ['Finalidade', 'Dados envolvidos', 'Base legal principal']);
  const rows = privacy.filter((block) => block.kind === 'table-row');
  assert.equal(rows.length, 11);
  assert.ok(rows.every((row) => row.cells?.length === 3));
  assert.ok(!privacy.some((block) => block.text.includes('---')));

  const notice = parseLegalDocument(PRIVACY_NOTICE);
  assert.equal(notice.filter((block) => block.kind === 'bullet').length, 6);
  assert.deepEqual(parseLegalDocument('   '), []);
});

test('consentimentos obrigatórios têm redação única e idade explícita', () => {
  assert.equal(LEGAL_CONSENT_COPY.terms, 'Li e aceito os Termos de uso.');
  assert.match(LEGAL_CONSENT_COPY.privacy, /Aviso de Privacidade/);
  assert.match(LEGAL_CONSENT_COPY.privacy, /Política de Privacidade/);
  assert.equal(LEGAL_CONSENT_COPY.age, 'Confirmo que tenho 18 anos ou mais.');
});
