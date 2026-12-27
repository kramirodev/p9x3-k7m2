import type { SportFormat } from '../api/types';
import { dateKeyToLocalDate, roundUpTimeSlot } from '../ui/datetime.ts';
import { lobbyFormatLabel } from './lobbyCourt.ts';
import { lobbyLevelLabel } from './lobbies.ts';

/** Regras de apresentação da tela "Criar lobby" (Q-184/#419). O servidor decide. */

export type LobbyEntryMode = 'invited' | 'direct' | 'approval';
export type LobbyLevelChoice = '' | 'beginner' | 'intermediate' | 'advanced';

export const LOBBY_DURATION_CHIPS = [60, 90, 120] as const;
export const LOBBY_MAX_DURATION_MINUTES = 240;
export const LOBBY_TIME_ROUND_MINUTES = 30;
export const LOBBY_NARROW_WIDTH_DP = 340;

const SHORT_WEEKDAYS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

const ENTRY_LABELS: Record<LobbyEntryMode, string> = {
  invited: 'Só convidados',
  direct: 'Entrar direto',
  approval: 'Aprovar pedidos',
};

export const LOBBY_ENTRY_OPTIONS: {
  id: LobbyEntryMode;
  title: string;
  description: string;
  key: boolean;
}[] = [
  {
    id: 'invited',
    title: 'Só convidados',
    description: 'Não aparece na fila; só entra quem você convidar.',
    key: false,
  },
  {
    id: 'direct',
    title: 'Entrar direto',
    description: 'Jogadores da fila casual ocupam vaga na hora.',
    key: true,
  },
  {
    id: 'approval',
    title: 'Aprovar pedidos',
    description: 'Você recebe pedidos de entrada e decide.',
    key: true,
  },
];

/** Linha curta do formato: `5x5 - até 10 jogadores`. */
export function lobbyFormatSummary(
  format: Pick<SportFormat, 'team_size' | 'total_participants'>,
): string {
  return `${format.team_size}x${format.team_size} - até ${format.total_participants} jogadores`;
}

/** Nível do perfil deixa explícito qual valor será usado se o dono não trocar. */
export function lobbyProfileLevelLabel(profileLevel: string | null | undefined): string {
  const valid =
    profileLevel === 'beginner' || profileLevel === 'intermediate' || profileLevel === 'advanced';
  return valid ? `Do meu perfil (${lobbyLevelLabel(profileLevel)})` : 'Do meu perfil';
}

/**
 * Duração efetiva em minutos: chip escolhido, valor de "Outro" ou padrão do
 * formato. `null` quando o valor não serve (vazio, zero, não numérico ou > 240).
 */
export function lobbyEffectiveDurationMinutes(input: {
  choice: number | 'custom' | null;
  customMinutes: string;
  formatDefaultMinutes: number | null | undefined;
}): number | null {
  const raw =
    input.choice === 'custom'
      ? input.customMinutes
      : (input.choice ?? input.formatDefaultMinutes ?? 60);
  const minutes = typeof raw === 'number' ? raw : Number(String(raw).trim());
  if (
    !Number.isFinite(minutes) ||
    minutes <= 0 ||
    minutes > LOBBY_MAX_DURATION_MINUTES ||
    !Number.isInteger(minutes)
  ) {
    return null;
  }
  return minutes;
}

export type LobbyScheduleRange = {
  /** Horário já arredondado para cima (o mesmo enviado ao servidor). */
  start: string;
  end: string;
};

/** Faixa ao vivo do lobby; o início sobe para o próximo múltiplo de 30 min. */
export function lobbyScheduleRange(
  time: string,
  durationMinutes: number | null,
): LobbyScheduleRange | null {
  const start = roundUpTimeSlot(time, LOBBY_TIME_ROUND_MINUTES);
  if (!start || durationMinutes === null || durationMinutes <= 0) {
    return null;
  }
  const [hours, minutes] = start.split(':').map(Number);
  const endTotal = (hours * 60 + minutes + durationMinutes) % (24 * 60);
  const end = `${String(Math.floor(endTotal / 60)).padStart(2, '0')}:${String(
    endTotal % 60,
  ).padStart(2, '0')}`;
  return { start, end };
}

/** Linha viva abaixo de Data/Horário: `Começa 19:30 - termina 21:00`. */
export function lobbyScheduleLabel(time: string, durationMinutes: number | null): string | null {
  const range = lobbyScheduleRange(time, durationMinutes);
  return range ? `Começa ${range.start} - termina ${range.end}` : null;
}

/** Data curta do resumo: `Sex 25/12`. */
export function lobbyDateLabel(dateKey: string): string {
  const date = dateKeyToLocalDate(dateKey);
  if (!date) {
    return dateKey;
  }
  return `${SHORT_WEEKDAYS[date.getDay()]} ${String(date.getDate()).padStart(2, '0')}/${String(
    date.getMonth() + 1,
  ).padStart(2, '0')}`;
}

/** Resumo único do rodapé: `Futebol 5x5 - Sex 25/12 - 19:30-21:00 - Só convidados`. */
export function lobbyCreateSummary(input: {
  sportName: string | null | undefined;
  formatName: string | null | undefined;
  dateKey: string;
  time: string;
  durationMinutes: number | null;
  entry: LobbyEntryMode;
}): string {
  const format = lobbyFormatLabel(input.sportName, input.formatName);
  const range = lobbyScheduleRange(input.time, input.durationMinutes);
  const timeRange = range ? `${range.start}-${range.end}` : input.time || '--:--';
  return [format, lobbyDateLabel(input.dateKey), timeRange, ENTRY_LABELS[input.entry]]
    .filter(Boolean)
    .join(' - ');
}

/** Custo exibido na linha: grátis, 1 chave ou incluído no Passe de Elite. */
export function lobbyEntryCostLabel(option: { key: boolean }, passCoversLobby: boolean): string {
  if (!option.key) {
    return 'Grátis';
  }
  return passCoversLobby ? 'Incluído no Passe' : '1 chave';
}

/** Sem Passe e sem chaves, os modos de fila ficam desabilitados (servidor revalida). */
export function lobbyEntryLocked(option: { key: boolean }, keyLocked: boolean): boolean {
  return option.key && keyLocked;
}

/** CTA só menciona o uso da chave quando a criação realmente vai consumir uma. */
export function lobbyCreateCtaLabel(entry: LobbyEntryMode, passCoversLobby: boolean): string {
  return entry !== 'invited' && !passCoversLobby ? 'Criar lobby - usar 1 chave' : 'Criar lobby';
}
