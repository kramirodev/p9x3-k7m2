import type { HonorResult } from '../api/types';

/**
 * Honra pós-partida (ADR 0084). O backend é a autoridade: o estado local só
 * reflete o que o servidor confirmou em `POST/GET /matches/{id}/honors`.
 */
export const HONOR_MAX = 2;
export const HONOR_WINDOW_HOURS = 48;

export type HonorStatus = 'open' | 'expired' | 'unavailable';

export type HonorRecord = {
  matchId: string;
  playerIds: string[];
  status: 'sent' | 'skipped';
  at: number;
};

const records = new Map<string, HonorRecord>();

export function honorWindowStatus(
  match: { state?: string | null; scheduled_end_at?: string | null } | null | undefined,
  now = Date.now(),
): HonorStatus {
  if (!match || match.state !== 'FINALIZED') {
    return 'unavailable';
  }
  const end = match.scheduled_end_at ? Date.parse(match.scheduled_end_at) : NaN;
  if (!Number.isFinite(end)) {
    return 'unavailable';
  }
  return now <= end + HONOR_WINDOW_HOURS * 3_600_000 ? 'open' : 'expired';
}

export function honorRecordFor(matchId: string | null | undefined): HonorRecord | null {
  return matchId ? (records.get(matchId) ?? null) : null;
}

export function clearHonorRecord(matchId: string | null | undefined): void {
  if (matchId) {
    records.delete(matchId);
  }
}

export function toggleHonorSelection(
  selected: readonly string[],
  userId: string,
  selfUserId: string | null | undefined,
): string[] {
  if (!userId || userId === selfUserId) {
    return [...selected];
  }
  if (selected.includes(userId)) {
    return selected.filter((id) => id !== userId);
  }
  if (selected.length >= HONOR_MAX) {
    return [...selected];
  }
  return [...selected, userId];
}

export function saveHonorRecord(
  matchId: string,
  playerIds: readonly string[],
  status: 'sent' | 'skipped',
): HonorRecord {
  const record: HonorRecord = {
    matchId,
    playerIds: status === 'skipped' ? [] : [...playerIds].slice(0, HONOR_MAX),
    status,
    at: Date.now(),
  };
  records.set(matchId, record);
  return record;
}

/** Converte a resposta do servidor no registro local; `null` se nada foi enviado. */
export function honorRecordFromServer(state: HonorResult): HonorRecord | null {
  if (!state.submitted) {
    return null;
  }
  return {
    matchId: state.match_id,
    playerIds: state.skipped ? [] : state.my_honoree_ids.slice(0, HONOR_MAX),
    status: state.skipped ? 'skipped' : 'sent',
    at: Date.now(),
  };
}

/** Só considera honras enviadas quando o servidor confirma exatamente a lista pedida. */
export function honorSubmissionConfirmed(
  state: HonorResult,
  requestedIds: readonly string[],
): boolean {
  if (!state.submitted || state.skipped) {
    return false;
  }
  const requested = [...new Set(requestedIds.filter(Boolean))].slice(0, HONOR_MAX);
  if (requested.length === 0) {
    return false;
  }
  const stored = new Set(state.my_honoree_ids);
  return stored.size === requested.length && requested.every((id) => stored.has(id));
}

/** Pulo só é confirmado quando o servidor registra a submissão vazia como pulada. */
export function honorSkipConfirmed(state: HonorResult): boolean {
  return state.submitted && state.skipped && state.my_honoree_ids.length === 0;
}
