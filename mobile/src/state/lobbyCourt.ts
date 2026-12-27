import type {
  ChosenCourtView,
  ClosedLobbyCourt,
  ClosedLobbyCourtCandidate,
  ClosedLobbyPoll,
  ClosedLobbyPollOption,
} from '../api/types';
import { cents } from '../ui/datetime.ts';

/** Ritmo de releitura enquanto a tela de quadra está aberta (sem ação do usuário). */
export const LOBBY_COURT_SYNC_MS = 10_000;

export const MIN_LOBBY_POLL_PARTICIPANTS = 2;

const SHORT_WEEKDAYS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

function twoDigits(value: number): string {
  return String(value).padStart(2, '0');
}

function validDate(value: string | null | undefined): Date | null {
  if (!value) {
    return null;
  }
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date : null;
}

/** Faixa curta no fuso do aparelho: `Sex 27/12 19:30-21:00`. */
export function lobbyCourtTimeRangeLabel(
  startsAt: string | null | undefined,
  endsAt: string | null | undefined,
): string | null {
  const start = validDate(startsAt);
  const end = validDate(endsAt);
  if (!start || !end) {
    return null;
  }
  const dateLabel = (date: Date) =>
    `${SHORT_WEEKDAYS[date.getDay()]} ${twoDigits(date.getDate())}/${twoDigits(date.getMonth() + 1)}`;
  const timeLabel = (date: Date) => `${twoDigits(date.getHours())}:${twoDigits(date.getMinutes())}`;
  const startDate = dateLabel(start);
  const endDate = dateLabel(end);
  if (startDate === endDate) {
    return `${startDate} ${timeLabel(start)}-${timeLabel(end)}`;
  }
  return `${startDate} ${timeLabel(start)}-${endDate} ${timeLabel(end)}`;
}

/** Evita repetir o esporte quando o nome do formato já o contém. */
export function lobbyFormatLabel(
  sportName: string | null | undefined,
  formatName: string | null | undefined,
): string {
  const sport = (sportName ?? '').trim();
  const format = (formatName ?? '').trim();
  if (!sport) {
    return format;
  }
  if (!format) {
    return sport;
  }
  if (format.toLocaleLowerCase('pt-BR').includes(sport.toLocaleLowerCase('pt-BR'))) {
    return format;
  }
  return `${sport} ${format}`;
}

/** Contexto do bloco: `Futebol 5x5 - Sex 27/12 19:30-21:00`. */
export function lobbyCourtContextLabel(input: {
  sportName: string | null | undefined;
  formatName: string | null | undefined;
  startsAt: string;
  endsAt: string;
}): string {
  const format = lobbyFormatLabel(input.sportName, input.formatName);
  const range = lobbyCourtTimeRangeLabel(input.startsAt, input.endsAt);
  return [format, range].filter(Boolean).join(' - ');
}

/** Contagem regressiva da votação a partir de `closes_at` do servidor. */
export function pollCountdownLabel(closesAt: string, nowMs: number): string {
  const end = validDate(closesAt);
  if (!end) {
    return '00:00';
  }
  const remainingSeconds = Math.max(0, Math.floor((end.getTime() - nowMs) / 1000));
  return `${twoDigits(Math.floor(remainingSeconds / 60))}:${twoDigits(remainingSeconds % 60)}`;
}

export type LobbyCourtBadge = {
  label: string;
  tone: 'default' | 'lime' | 'blue' | 'green' | 'orange' | 'red';
};

/** Selo único de estado do bloco "Quadra do lobby". */
export function lobbyCourtStageBadge(stage: LobbyCourtStage): LobbyCourtBadge | null {
  if (stage === 'poll_open') {
    return { label: 'Na votação', tone: 'lime' };
  }
  if (stage === 'poll_closed' || stage === 'poll_undecided') {
    return { label: 'Votação encerrada', tone: 'orange' };
  }
  if (stage === 'choose_system' || stage === 'choose_users') {
    return { label: 'Escolhendo quadra', tone: 'blue' };
  }
  if (stage === 'court_pending') {
    return { label: 'Aguardando rateio', tone: 'orange' };
  }
  if (stage === 'confirmed') {
    return { label: 'Quadra confirmada', tone: 'green' };
  }
  if (stage === 'cancelled') {
    return { label: 'Lobby cancelado', tone: 'red' };
  }
  return null;
}

export type LobbyCourtStage =
  | 'cancelled'
  | 'confirmed'
  | 'court_pending'
  | 'choose_system'
  | 'choose_users'
  | 'poll_open'
  | 'poll_closed'
  | 'poll_undecided'
  | 'no_poll';

/**
 * Traduz o estado canônico do servidor (lobby + enquete + quadra) em uma etapa
 * de apresentação. Nada aqui decide regra: só lê o que o backend devolveu.
 */
export function lobbyCourtStage(input: {
  lobbyStatus: string;
  poll: ClosedLobbyPoll | null;
  court: ClosedLobbyCourt | null;
}): LobbyCourtStage {
  const { lobbyStatus, poll, court } = input;
  if (lobbyStatus === 'CANCELLED' || court?.status === 'CANCELLED') {
    return 'cancelled';
  }
  if (court?.court || court?.court_info) {
    const status = court.status || lobbyStatus;
    return status === 'CONFIRMED' ? 'confirmed' : 'court_pending';
  }
  if (poll?.status === 'OPEN') {
    return 'poll_open';
  }
  if (poll?.status === 'CLOSED') {
    return 'poll_closed';
  }
  if (poll?.status === 'EXECUTED') {
    if (poll.result?.decision === 'DECIDED') {
      return (poll.result.who_decides ?? court?.chooser) === 'USERS'
        ? 'choose_users'
        : 'choose_system';
    }
    return 'poll_undecided';
  }
  return 'no_poll';
}

export function pollStatusLabel(status: string): string {
  if (status === 'OPEN') {
    return 'Votação aberta';
  }
  if (status === 'CLOSED') {
    return 'Votação encerrada';
  }
  if (status === 'EXECUTED') {
    return 'Votação apurada';
  }
  return 'Votação';
}

export function whoDecidesLabel(choice: string | null | undefined): string {
  if (choice === 'SYSTEM') {
    return 'Sistema escolhe';
  }
  if (choice === 'USERS') {
    return 'Participantes escolhem';
  }
  return 'A definir';
}

export function pollOptionLabel(poll: ClosedLobbyPoll | null, code: string | null): string {
  if (!code) {
    return 'A definir';
  }
  const option = poll?.options.find((item) => item.code === code);
  if (option) {
    return option.label;
  }
  if (code === 'PUBLIC') {
    return 'Pública — grátis';
  }
  return code.replaceAll('_', ' ');
}

export function pollOptionCostLabel(option: ClosedLobbyPollOption): string {
  if (option.is_public || option.tickets_per_seat <= 0) {
    return 'Grátis · sem ingressos';
  }
  const count = option.tickets_per_seat;
  return `${count} ${count === 1 ? 'ingresso' : 'ingressos'} por vaga`;
}

export function myPollVote(poll: ClosedLobbyPoll, userId: string) {
  return poll.votes.find((vote) => vote.user_id === userId) ?? null;
}

/** Contagem por categoria: usa o placar congelado após apuração ou os votos atuais. */
export function pollCategoryVotes(poll: ClosedLobbyPoll): Record<string, number> {
  if (poll.result) {
    return Object.fromEntries(poll.result.category_tally.map((item) => [item.code, item.votes]));
  }
  const counts: Record<string, number> = {};
  for (const vote of poll.votes) {
    counts[vote.category] = (counts[vote.category] ?? 0) + 1;
  }
  return counts;
}

export function pollWhoDecidesVotes(poll: ClosedLobbyPoll): { SYSTEM: number; USERS: number } {
  if (poll.result) {
    const byCode = Object.fromEntries(
      poll.result.who_decides_tally.map((item) => [item.code, item.votes]),
    );
    return {
      SYSTEM: Number(byCode.SYSTEM ?? 0),
      USERS: Number(byCode.USERS ?? 0),
    };
  }
  const counts = { SYSTEM: 0, USERS: 0 };
  for (const vote of poll.votes) {
    if (vote.who_decides === 'USERS') {
      counts.USERS += 1;
    } else if (vote.who_decides === 'SYSTEM') {
      counts.SYSTEM += 1;
    }
  }
  return counts;
}

export function pollOutcomeTitle(poll: ClosedLobbyPoll): string {
  const decision = poll.result?.decision;
  if (decision === 'DECIDED') {
    return 'Categoria decidida';
  }
  if (decision === 'NO_QUORUM') {
    return 'Sem quórum';
  }
  if (decision === 'NO_MAJORITY') {
    return 'Sem maioria';
  }
  return 'Votação encerrada';
}

export function pollOutcomeDetail(poll: ClosedLobbyPoll): string {
  const result = poll.result;
  if (!result) {
    return '';
  }
  if (result.decision === 'DECIDED') {
    return `${pollOptionLabel(poll, result.category)} · ${whoDecidesLabel(result.who_decides)}`;
  }
  if (result.decision === 'NO_QUORUM') {
    return 'Não houve votos suficientes para decidir a categoria.';
  }
  if (result.decision === 'NO_MAJORITY') {
    return 'Nenhuma categoria teve a maioria dos votos.';
  }
  return 'A votação terminou sem decisão.';
}

/** O dono abre (ou reabre após rodada sem decisão) enquanto o lobby aceita participantes. */
export function canOpenLobbyPoll(input: {
  isOwner: boolean;
  lobbyStatus: string;
  participantCount: number;
  poll: ClosedLobbyPoll | null;
}): boolean {
  const { isOwner, lobbyStatus, participantCount, poll } = input;
  if (!isOwner) {
    return false;
  }
  if (lobbyStatus !== 'OPEN' && lobbyStatus !== 'FULL') {
    return false;
  }
  if (participantCount < MIN_LOBBY_POLL_PARTICIPANTS) {
    return false;
  }
  if (poll === null) {
    return true;
  }
  return poll.status === 'EXECUTED' && poll.result?.decision !== 'DECIDED';
}

export function lobbyCourtCta(stage: LobbyCourtStage, isOwner: boolean, canVote: boolean): string {
  if (stage === 'poll_open') {
    return canVote ? 'Confirmar voto' : 'Aguardar votação';
  }
  if (stage === 'poll_closed') {
    return 'Apurar votação';
  }
  if (stage === 'poll_undecided') {
    return isOwner ? 'Abrir nova votação' : 'Aguardar o dono';
  }
  if (stage === 'choose_system') {
    return isOwner ? 'Confirmar quadra' : 'Aguardar o dono';
  }
  if (stage === 'choose_users') {
    return 'Escolher';
  }
  if (stage === 'court_pending') {
    return 'Aguardando rateio';
  }
  if (stage === 'confirmed') {
    return 'Ver partida';
  }
  if (stage === 'no_poll') {
    return isOwner ? 'Abrir votação' : 'Aguardar o dono';
  }
  return 'Ver lobby';
}

export function lobbyCourtHint(stage: LobbyCourtStage, isOwner: boolean): string {
  if (stage === 'poll_open') {
    return 'Escolha a categoria da quadra e quem decide.';
  }
  if (stage === 'poll_closed') {
    return 'Votação encerrada - aguardando apuração.';
  }
  if (stage === 'poll_undecided') {
    return isOwner
      ? 'A votação terminou sem decisão. Abra uma nova votação.'
      : 'Aguarde o dono abrir uma nova votação.';
  }
  if (stage === 'choose_system') {
    return isOwner
      ? 'O sistema escolhe a melhor quadra disponível nesta categoria e reserva para o horário do lobby.'
      : 'Aguardando o dono confirmar a quadra escolhida pelo sistema.';
  }
  if (stage === 'choose_users') {
    return 'Escolha uma das quadras disponíveis na categoria vencedora para o horário do lobby.';
  }
  if (stage === 'court_pending') {
    return 'Aguardando rateio. O pagamento em grupo ainda não está disponível no app.';
  }
  if (stage === 'confirmed') {
    return 'Quadra confirmada e partida criada.';
  }
  if (stage === 'cancelled') {
    return 'Lobby cancelado.';
  }
  return isOwner
    ? 'Abra a votação para o grupo escolher a categoria da quadra e quem decide.'
    : 'O dono ainda não abriu a votação.';
}

export function courtCandidateCostLabel(candidate: ClosedLobbyCourtCandidate): string {
  if (candidate.is_public) {
    return 'Grátis · sem ingressos';
  }
  const perSeat = `${cents(candidate.price_per_seat_cents)} por jogador`;
  if (candidate.tickets_per_seat === null) {
    return perSeat;
  }
  const count = candidate.tickets_per_seat;
  return `${perSeat} · ${count} ${count === 1 ? 'ingresso' : 'ingressos'} por vaga`;
}

export function courtCandidateDistanceLabel(distanceKm: number | null): string | null {
  if (distanceKm === null || !Number.isFinite(distanceKm)) {
    return null;
  }
  return `${distanceKm.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} km`;
}

/** Horário da candidata vindo do servidor (`starts_at`/`ends_at`). */
export function courtCandidateScheduleLabel(
  candidate: Pick<ClosedLobbyCourtCandidate, 'starts_at' | 'ends_at'>,
): string | null {
  return lobbyCourtTimeRangeLabel(candidate.starts_at, candidate.ends_at);
}

/** Quadra completa para o `CourtInfoCard`, com fallback para respostas antigas. */
export function chosenCourtFromLobbyCourt(court: ClosedLobbyCourt | null): ChosenCourtView | null {
  if (!court) {
    return null;
  }
  if (court.court_info) {
    return court.court_info;
  }
  const candidate = court.court;
  if (!candidate) {
    return null;
  }
  return {
    venue_id: candidate.venue_id,
    space_id: candidate.space_id,
    venue_name: candidate.venue_name,
    space_name: candidate.space_name,
    is_public: candidate.is_public,
    address_line: null,
    city: candidate.city,
    state: null,
    postal_code: null,
    latitude: null,
    longitude: null,
    timezone: '',
    price_cents: candidate.price_cents,
    photos: candidate.photo_url
      ? [
          {
            id: `candidate:${candidate.space_id}`,
            caption: null,
            content_type: 'image/jpeg',
            content_url: candidate.photo_url,
          },
        ]
      : [],
  };
}

/** Linha extra de rateio por jogador; pública não tem custo nem repetição. */
export function lobbyCourtPerSeatLabel(court: ClosedLobbyCourt | null): string | null {
  const candidate = court?.court;
  if (!candidate || candidate.is_public || candidate.price_per_seat_cents <= 0) {
    return null;
  }
  const perSeat = `Por jogador: ${cents(candidate.price_per_seat_cents)}`;
  const tickets = candidate.tickets_per_seat ?? court?.booking?.tickets_per_seat ?? null;
  if (tickets === null) {
    return perSeat;
  }
  return `${perSeat} · ${tickets} ${tickets === 1 ? 'ingresso' : 'ingressos'} por vaga`;
}
