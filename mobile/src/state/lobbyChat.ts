import type { ChatMessage } from '../api/types';

/**
 * Regras puras do chat do lobby.
 *
 * O backend aceita apenas texto puro no `body` (até 2.000 caracteres) e não
 * publica evento de "digitando". Emotes antigos viajam como
 * `[emote:<chave>]` e são exibidos como texto legível por `emotePlainText`.
 */

export const LOBBY_CHAT_MESSAGE_MAX = 2_000;

export type LobbyChatRowStatus = 'sent' | 'sending' | 'failed';

export type LobbyChatRow = {
  /** Chave estável da lista: id do servidor ou id temporário do envio. */
  key: string;
  serverId: string | null;
  senderId: string;
  body: string;
  createdAt: string;
  status: LobbyChatRowStatus;
  /** Nome público do remetente vindo do servidor; nulo cai no fallback. */
  senderDisplayName?: string | null;
  senderAvatarUrl?: string | null;
  /** Mantida entre tentativas para o servidor devolver o mesmo resultado. */
  idempotencyKey?: string;
  errorText?: string;
};

export type LobbyResultAction = {
  label: string;
  target: 'result-review';
};

/**
 * Ação de resultado disponível no lobby. O servidor só abre a votação em
 * `RESULT_PENDING` (partida encerrada, resultado pendente); depois disso o
 * resultado pode ser consultado em `DISPUTED`/`FINALIZED`. Em
 * `PENDING_CONFIRMATION`, `READY` ou `IN_PROGRESS` a partida ainda não
 * aconteceu, então nada é oferecido.
 */
export function lobbyChatResultAction(state: string | null | undefined): LobbyResultAction | null {
  if (state === 'RESULT_PENDING' || state === 'DISPUTED' || state === 'FINALIZED') {
    return { label: 'Ver resultado', target: 'result-review' };
  }
  return null;
}

/** `true` só quando a partida foi encerrada e o relato de resultado está aberto. */
export function lobbyChatReportResultOpen(state: string | null | undefined): boolean {
  return state === 'RESULT_PENDING';
}

/** `body` trimado dentro do limite aceito pelo servidor, ou `null` se inválido. */
export function lobbyChatTrimmedBody(value: string): string | null {
  const body = value.trim();
  if (!body || body.length > LOBBY_CHAT_MESSAGE_MAX) {
    return null;
  }
  return body;
}

export function isLobbyChatMessage(value: unknown): value is ChatMessage {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.id === 'string' &&
    typeof candidate.lobby_id === 'string' &&
    typeof candidate.sender_id === 'string' &&
    typeof candidate.body === 'string' &&
    typeof candidate.created_at === 'string'
  );
}

/** Lê `event.data` do WS sem confiar no formato além do contrato. */
export function lobbyChatMessageFromEvent(value: unknown): ChatMessage | null {
  if (!isLobbyChatMessage(value)) {
    return null;
  }
  return {
    id: value.id,
    lobby_id: value.lobby_id,
    sender_id: value.sender_id,
    display_name: typeof value.display_name === 'string' ? value.display_name : null,
    body: value.body,
    created_at: value.created_at,
    sender_avatar_url: typeof value.sender_avatar_url === 'string' ? value.sender_avatar_url : null,
  };
}

export function lobbyChatRowFromMessage(message: ChatMessage): LobbyChatRow {
  return {
    key: message.id,
    serverId: message.id,
    senderId: message.sender_id,
    body: message.body,
    createdAt: message.created_at,
    status: 'sent',
    senderDisplayName: message.display_name ?? null,
    senderAvatarUrl: message.sender_avatar_url ?? null,
  };
}

/** Nome exibido na bolha: "Você" para si, nome público se houver, senão fallback. */
export function lobbyChatSenderName(
  row: Pick<LobbyChatRow, 'senderDisplayName'>,
  mine: boolean,
): string {
  if (mine) {
    return 'Você';
  }
  const name = row.senderDisplayName?.trim();
  return name ? name : 'Jogador';
}

/**
 * Ordem cronológica com desempate estável. Datas inválidas não derrubam a
 * lista: vão para o começo e a chave decide a posição relativa.
 */
export function compareLobbyChatRows(left: LobbyChatRow, right: LobbyChatRow): number {
  const leftTime = Date.parse(left.createdAt);
  const rightTime = Date.parse(right.createdAt);
  const leftValue = Number.isNaN(leftTime) ? 0 : leftTime;
  const rightValue = Number.isNaN(rightTime) ? 0 : rightTime;
  if (leftValue !== rightValue) {
    return leftValue - rightValue;
  }
  return left.key.localeCompare(right.key);
}

export function lobbyChatRowsFromMessages(messages: readonly ChatMessage[]): LobbyChatRow[] {
  return messages.map(lobbyChatRowFromMessage).sort(compareLobbyChatRows);
}

function rowKey(row: LobbyChatRow): string {
  return row.serverId ?? row.key;
}

/**
 * Une mensagens confirmadas, do WS e bolhas otimistas. O mesmo id do servidor
 * nunca duplica e uma resposta antiga não rebaixa uma mensagem confirmada.
 */
export function mergeLobbyChatRows(
  existing: readonly LobbyChatRow[],
  incoming: readonly LobbyChatRow[],
): LobbyChatRow[] {
  const merged = new Map<string, LobbyChatRow>();
  const add = (row: LobbyChatRow) => {
    const id = rowKey(row);
    const current = merged.get(id);
    if (!current) {
      merged.set(id, row);
      return;
    }
    if (current.serverId !== null && row.serverId === null) {
      return;
    }
    // Um evento/GET sem os campos públicos não apaga nome/avatar já resolvidos.
    merged.set(id, {
      ...row,
      senderDisplayName: row.senderDisplayName ?? current.senderDisplayName ?? null,
      senderAvatarUrl: row.senderAvatarUrl ?? current.senderAvatarUrl ?? null,
    });
  };
  for (const row of existing) {
    add(row);
  }
  for (const row of incoming) {
    add(row);
  }
  return [...merged.values()].sort(compareLobbyChatRows);
}

export function insertLobbyChatRow(
  rows: readonly LobbyChatRow[],
  row: LobbyChatRow,
): LobbyChatRow[] {
  return mergeLobbyChatRows(
    rows.filter((item) => item.key !== row.key),
    [row],
  );
}

/**
 * O POST voltou com a mensagem real. A bolha local sai mesmo que o WS já tenha
 * entregado a confirmação antes da resposta.
 */
export function reconcileLobbyChatSend(
  rows: readonly LobbyChatRow[],
  localKey: string,
  saved: ChatMessage,
): LobbyChatRow[] {
  return mergeLobbyChatRows(
    rows.filter((row) => row.key !== localKey && row.serverId !== saved.id),
    [lobbyChatRowFromMessage(saved)],
  );
}

export function markLobbyChatSendFailed(
  rows: readonly LobbyChatRow[],
  localKey: string,
  errorText: string,
): LobbyChatRow[] {
  return rows.map((row) => (row.key === localKey ? { ...row, status: 'failed', errorText } : row));
}

/** Repetição usa a mesma `Idempotency-Key`, então o servidor não duplica. */
export function markLobbyChatSendRetrying(
  rows: readonly LobbyChatRow[],
  localKey: string,
): LobbyChatRow[] {
  return rows.map((row) =>
    row.key === localKey ? { ...row, status: 'sending', errorText: undefined } : row,
  );
}

const LOBBY_CHAT_ERROR_COPY: Record<string, string> = {
  chat_closed: 'O chat deste lobby foi encerrado.',
  lobby_access_denied: 'Você não participa mais deste lobby.',
  invalid_message: 'Mensagem vazia ou acima de 2.000 caracteres.',
  rate_limited: 'Muitas mensagens em pouco tempo. Aguarde.',
  network_unavailable: 'Sem conexão. Tente de novo.',
  request_timeout: 'Sem conexão. Tente de novo.',
  invalid_token: 'Sessão expirada. Entre novamente.',
  session_expired: 'Sessão expirada. Entre novamente.',
};

export function lobbyChatErrorCopy(code: string): string {
  return LOBBY_CHAT_ERROR_COPY[code] ?? 'Não enviada. Tente de novo.';
}
