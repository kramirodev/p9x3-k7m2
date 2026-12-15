import {
  LEGAL_EFFECTIVE_DATE,
  LEGAL_VERSION,
  PRIVACY_NOTICE,
  PRIVACY_POLICY,
  TERMS_OF_USE,
} from './documents.ts';

export type LegalDocKey = 'terms' | 'privacy' | 'notice';

export type LegalDocumentInfo = {
  key: LegalDocKey;
  title: string;
  content: string;
};

/** Ordem de exibição dos documentos no leitor e nos atalhos de leitura. */
export const LEGAL_DOC_ORDER: readonly LegalDocKey[] = ['terms', 'privacy', 'notice'];

export const LEGAL_DOCS: Record<LegalDocKey, LegalDocumentInfo> = {
  terms: { key: 'terms', title: 'Termos de uso', content: TERMS_OF_USE },
  privacy: { key: 'privacy', title: 'Política de privacidade', content: PRIVACY_POLICY },
  notice: { key: 'notice', title: 'Aviso de privacidade', content: PRIVACY_NOTICE },
};

/** Parâmetro `doc` da rota `terms`: qualquer valor desconhecido cai nos Termos. */
export function selectLegalDocument(value: unknown): LegalDocKey {
  return value === 'privacy' || value === 'notice' ? value : 'terms';
}

export function getLegalDocument(value: unknown): LegalDocumentInfo {
  return LEGAL_DOCS[selectLegalDocument(value)];
}

export const LEGAL_VERSION_LABEL = `v${LEGAL_VERSION}`;

export const LEGAL_EFFECTIVE_LABEL = `Vigência: ${LEGAL_EFFECTIVE_DATE}`;

/**
 * Textos dos consentimentos obrigatórios. As caixas começam sempre desmarcadas
 * e usam a mesma redação em todos os fluxos de entrada/cadastro.
 */
export const LEGAL_CONSENT_COPY = {
  terms: 'Li e aceito os Termos de uso.',
  privacy:
    'Li o Aviso de Privacidade e a Política de Privacidade e estou ciente do tratamento descrito.',
  age: 'Confirmo que tenho 18 anos ou mais.',
} as const;

export const LEGAL_LINK_LABELS: Record<LegalDocKey, string> = {
  terms: 'Ler Termos de uso completos',
  privacy: 'Ler Política de Privacidade completa',
  notice: 'Ler Aviso de Privacidade',
};

export type LegalBlockKind =
  'title' | 'heading' | 'meta' | 'paragraph' | 'bullet' | 'item' | 'table-head' | 'table-row';

export type LegalBlock = {
  id: number;
  kind: LegalBlockKind;
  text: string;
  /** Células já separadas para as linhas da tabela da Política de Privacidade. */
  cells?: string[];
};

function isMetaLine(line: string): boolean {
  return /^(Versão|Data de vigência):/.test(line);
}

function isAllCapsHeading(line: string): boolean {
  if (line.length > 140 || /^[-|]/.test(line)) {
    return false;
  }
  const letters = line.replace(/[^A-Za-zÀ-ÖØ-öø-ÿ]/g, '');
  return letters.length > 0 && letters === letters.toUpperCase();
}

function parseTableRow(line: string): string[] {
  return line
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim());
}

function isSeparatorCell(cell: string): boolean {
  return /^:?-{3,}:?$/.test(cell);
}

/**
 * Quebra o texto jurídico embarcado em blocos legíveis para a tela de leitura.
 * Os documentos embarcados não usam markdown: títulos ficam em caixa alta,
 * listas começam com `- ` ou `a)` e a Política contém uma tabela com `|`.
 */
export function parseLegalDocument(content: string): LegalBlock[] {
  const normalized = content.replace(/\r\n?/g, '\n').trim();
  if (!normalized) {
    return [];
  }
  const blocks: LegalBlock[] = [];
  const push = (kind: LegalBlockKind, text: string, cells?: string[]) => {
    blocks.push(
      cells ? { id: blocks.length, kind, text, cells } : { id: blocks.length, kind, text },
    );
  };
  for (const rawBlock of normalized.split(/\n[ \t]*\n+/)) {
    const lines = rawBlock
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
    if (lines.length === 0) {
      continue;
    }
    if (lines.every((line) => line.startsWith('|'))) {
      const rows = lines.map(parseTableRow).filter((cells) => !cells.every(isSeparatorCell));
      rows.forEach((cells, index) => {
        push(index === 0 ? 'table-head' : 'table-row', cells.join(' — '), cells);
      });
      continue;
    }
    if (lines.length === 1) {
      const [line] = lines;
      if (isMetaLine(line)) {
        push('meta', line);
      } else if (isAllCapsHeading(line)) {
        push(blocks.length === 0 ? 'title' : 'heading', line);
      } else {
        push('paragraph', line);
      }
      continue;
    }
    for (const line of lines) {
      if (isMetaLine(line)) {
        push('meta', line);
      } else if (line.startsWith('- ')) {
        push('bullet', line.slice(2).trim());
      } else if (/^[a-z]\)\s/.test(line)) {
        push('item', line);
      } else if (isAllCapsHeading(line)) {
        push('heading', line);
      } else {
        push('paragraph', line);
      }
    }
  }
  return blocks;
}
