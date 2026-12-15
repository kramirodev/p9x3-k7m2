import type { Mission, TrackLevel } from '../api/types';

/**
 * Sinais de progressão derivados de leitura do servidor.
 *
 * Regra única: o app nunca infere nível/missão por XP ou por cache antigo.
 * Só há sinal quando uma leitura aplicada devolve valor maior que o último
 * aplicado na sessão (nível) ou uma missão que passou a concluída (missão).
 */

export type LevelUpSignal = { from: number; to: number };

/**
 * `previous` nulo é a primeira leitura da sessão: semeia sem celebrar.
 * Nível 0/negativo é ausência de dado, nunca um evento.
 */
export function levelUpSignal(previous: number | null, next: number): LevelUpSignal | null {
  if (previous == null || !Number.isFinite(next) || next <= 0) {
    return null;
  }
  // Nível 0 é um nível real (conta nova), mas ainda não é evento: a primeira
  // leitura da sessão semeia. 0 → 1 é subida de verdade e celebra.
  if (!Number.isFinite(previous) || previous < 0 || next <= previous) {
    return null;
  }
  return { from: previous, to: next };
}

export type MissionSignal = { code: string; xp: number };

/**
 * Títulos das missões semanais atuais (contrato `MissionView.code`).
 * Código desconhecido — inclusive cache antigo de `play_one`/`new_venue` —
 * cai num rótulo seguro, nunca no código cru nem em texto seco.
 */
const MISSION_TITLES: Record<string, string> = {
  play_two: 'Jogue 2 partidas na semana',
  on_time_checkin: 'Faça check-in no horário em 1 partida',
  explore: 'Conheça uma quadra nova ou jogue 1 partida casual em outro esporte',
};

const MISSION_DESCRIPTIONS: Record<string, string> = {
  explore: 'Escolha uma das duas',
};

export function missionTitle(code: string): string {
  return MISSION_TITLES[code] ?? 'Missão da semana';
}

/** Linha de apoio curta de uma missão, ou `null` quando o título basta. */
export function missionDescription(code: string): string | null {
  return MISSION_DESCRIPTIONS[code] ?? null;
}

/** Texto acessível da cerimônia/anúncio de missão concluída. */
export function missionCeremonyAnnouncement(code: string, xp: number): string {
  return `Missão concluída: ${missionTitle(code)}. +${xp} XP.`;
}

/** Semeia a memória no primeiro contato com a lista da sessão, sem celebrar. */
export function seedMissionCodes(missions: Pick<Mission, 'code' | 'completed'>[]): Set<string> {
  return new Set(missions.filter((mission) => mission.completed).map((mission) => mission.code));
}

/**
 * Missões que passaram a concluídas desde a última leitura. Missão que voltou a
 * `false` (reset semanal) sai do conjunto, permitindo celebrar a semana seguinte.
 */
export function missionSignals(
  seen: ReadonlySet<string>,
  missions: Pick<Mission, 'code' | 'completed' | 'xp_reward'>[],
): { seen: Set<string>; events: MissionSignal[] } {
  const next = new Set(seen);
  const events: MissionSignal[] = [];
  for (const mission of missions) {
    if (mission.completed) {
      if (!next.has(mission.code)) {
        next.add(mission.code);
        events.push({ code: mission.code, xp: mission.xp_reward });
      }
    } else {
      next.delete(mission.code);
    }
  }
  return { seen: next, events };
}

/**
 * Mantém na fila só eventos ainda confirmados como concluídos pela leitura
 * atual. Reset semanal (ou correção do servidor) descarta evento pendente
 * para não animar uma missão que voltou a ficar em aberto.
 */
export function pruneMissionEvents<T extends { code: string }>(
  events: T[],
  missions: Pick<Mission, 'code' | 'completed'>[],
): T[] {
  return events.filter((event) =>
    missions.some((mission) => mission.code === event.code && mission.completed),
  );
}

export type RewardClaimPayload = {
  level: number;
  itemName: string;
  itemCode: string | null;
  track: string;
  freeTickets: number;
};

/**
 * Payload local da cerimônia a partir do `TrackLevel` devolvido pelo POST.
 * O `fallback` cobre servidor antigo/sem item; nunca inventa um item novo.
 */
export function rewardClaimPayload(
  claimed: TrackLevel,
  fallback: { level: number; itemName: string; track: string },
): RewardClaimPayload {
  return {
    level: claimed.level,
    itemName: claimed.item_name ?? fallback.itemName,
    itemCode: claimed.item_code,
    track: claimed.track || fallback.track,
    freeTickets: Math.max(0, claimed.free_tickets ?? 0),
  };
}

export type TrackReward = {
  level: number;
  itemName: string | null;
  freeTickets: number;
  track: string;
  xpRequired: number;
  /** XP que falta para este nível abrir; 0 quando já abriu. */
  missingXp: number;
  /** O servidor já liberou o resgate deste nível. */
  available: boolean;
};

type TrackRewardRow = Pick<
  TrackLevel,
  'level' | 'item_name' | 'free_tickets' | 'track' | 'xp_required' | 'claimed' | 'available'
>;

/**
 * Um nível só é recompensa quando entrega algo (item ou ingressos). Níveis de
 * XP puro são checkpoints: resgatar não credita nada e a UI não deve chamá-los
 * de "recompensa".
 *
 * `xp` é o XP total do servidor; `missingXp` usa o `xp_required` de cada nível.
 */
export function isRewardLevel(level: Pick<TrackLevel, 'item_name' | 'free_tickets'>): boolean {
  return !!level.item_name?.trim() || level.free_tickets > 0;
}

/**
 * Próxima recompensa real ainda não resgatada, na ordem da trilha. Devolve
 * `null` quando não há nenhuma (tudo resgatado ou trilha sem itens).
 */
export function nextTrackReward(levels: TrackRewardRow[], xp: number): TrackReward | null {
  const next = levels
    .filter((item) => isRewardLevel(item) && !item.claimed)
    .sort((left, right) => left.level - right.level)[0];
  if (!next) {
    return null;
  }
  const missingXp = Math.max(0, next.xp_required - Math.max(0, xp));
  return {
    level: next.level,
    itemName: next.item_name?.trim() || null,
    freeTickets: Math.max(0, next.free_tickets),
    track: next.track,
    xpRequired: next.xp_required,
    missingXp,
    // O XP do servidor é monotônico: se ele já alcança o nível, a recompensa
    // abriu, mesmo que a flag `available` venha de um track em cache.
    available: next.available || missingXp === 0,
  };
}
