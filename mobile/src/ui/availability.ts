/**
 * Regras puras da disponibilidade semanal, sem React Native, para a tela
 * Disponibilidade, o onboarding e o AddWindowSheet.
 *
 * O backend (`PUT /me/availability`) substitui a lista inteira e recusa
 * (HTTP 400 `invalid_availability`) janelas com `start >= end` ou sobrepostas
 * no mesmo dia. Espelhamos essas regras antes do envio para explicar em PT-BR
 * e nunca depender do erro cru. Fuso: o app inteiro usa America/Sao_Paulo.
 */

export const AVAILABILITY_TIME_ZONE = 'America/Sao_Paulo';
export const MAX_AVAILABILITY_WINDOWS = 50;
export const WEEKDAY_SHORT = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'] as const;

export type AvailabilityWindow = {
  weekday: number;
  start_time: string;
  end_time: string;
  timezone: string;
};

export const AVAILABILITY_COPY = {
  format: 'Informe os horários no formato HH:MM. Ex.: 1900 vira 19:00.',
  order: 'O fim precisa ser depois do início.',
  noDay: 'Escolha pelo menos um dia.',
  invalidWindow: 'Há um horário inválido na sua disponibilidade. Remova ou ajuste esse horário.',
  overlap: 'Há horários sobrepostos no mesmo dia. Remova ou ajuste um deles.',
  server: 'Há horários sobrepostos ou inválidos no mesmo dia. Remova ou ajuste um deles.',
  limit: `Você pode salvar no máximo ${MAX_AVAILABILITY_WINDOWS} horários.`,
  timezone: 'Horário de Brasília',
  entryFallback: 'Horário não informado',
} as const;

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

/** Segundos desde 00:00 para `H`, `HH`, `H:MM`, `HH:MM` ou `HH:MM:SS`; `null` se inválido. */
export function parseClockSeconds(value: string): number | null {
  const cleaned = value.trim();
  if (!cleaned) {
    return null;
  }
  const parts = cleaned.split(':');
  if (parts.length > 3) {
    return null;
  }
  const [hourPart = '', minutePart = '00', secondPart = '00'] = parts;
  if (!/^\d{1,2}$/.test(hourPart)) {
    return null;
  }
  if (minutePart !== '' && !/^\d{1,2}$/.test(minutePart)) {
    return null;
  }
  if (secondPart !== '' && !/^\d{1,2}$/.test(secondPart)) {
    return null;
  }
  const hours = Number(hourPart);
  const minutes = minutePart === '' ? 0 : Number(minutePart);
  const seconds = secondPart === '' ? 0 : Number(secondPart);
  if (hours > 23 || minutes > 59 || seconds > 59) {
    return null;
  }
  return hours * 3600 + minutes * 60 + seconds;
}

/** Normaliza para o formato da API (`HH:MM:SS`); `null` se inválido. */
export function normalizeApiTime(value: string): string | null {
  const total = parseClockSeconds(value);
  if (total === null) {
    return null;
  }
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  return `${pad2(hours)}:${pad2(minutes)}:${pad2(seconds)}`;
}

export function isValidWeekday(value: number): boolean {
  return Number.isInteger(value) && value >= 1 && value <= 7;
}

export function weekdayLabel(weekday: number): string {
  return WEEKDAY_SHORT[weekday - 1] ?? `Dia ${weekday}`;
}

/** Lista curta e ordenada na ordem da semana (ex.: `Seg, Qua`). */
export function formatWeekdayList(days: number[]): string {
  const unique = [...new Set(days)].filter(isValidWeekday).sort((a, b) => a - b);
  return unique.map(weekdayLabel).join(', ');
}

/** Rótulo de uma janela (ex.: `17:00–19:00`). */
export function formatWindowLabel(
  window: Pick<AvailabilityWindow, 'start_time' | 'end_time'>,
): string {
  const start = parseClockSeconds(window.start_time);
  const end = parseClockSeconds(window.end_time);
  const label = (value: string, seconds: number | null) =>
    seconds === null
      ? value
      : `${pad2(Math.floor(seconds / 3600))}:${pad2(Math.floor((seconds % 3600) / 60))}`;
  return `${label(window.start_time, start)}–${label(window.end_time, end)}`;
}

/** Alterna um dia na multi-seleção; devolve sempre ordenado e sem duplicatas. */
export function toggleWeekday(days: number[], weekday: number): number[] {
  if (!isValidWeekday(weekday)) {
    return [...days];
  }
  const next = new Set(days);
  if (next.has(weekday)) {
    next.delete(weekday);
  } else {
    next.add(weekday);
  }
  return [...next].filter(isValidWeekday).sort((a, b) => a - b);
}

/** Expande a mesma faixa para cada dia selecionado, na ordem da semana. */
export function expandWindow(
  days: number[],
  startTime: string,
  endTime: string,
  timezone: string = AVAILABILITY_TIME_ZONE,
): AvailabilityWindow[] {
  const start = normalizeApiTime(startTime);
  const end = normalizeApiTime(endTime);
  if (!start || !end) {
    return [];
  }
  const unique = [...new Set(days)].filter(isValidWeekday).sort((a, b) => a - b);
  return unique.map((weekday) => ({
    weekday,
    start_time: start,
    end_time: end,
    timezone,
  }));
}

/** Sobreposição no mesmo dia: limites que só se tocam (17–19 e 19–21) são válidos. */
export function windowsOverlap(
  a: Pick<AvailabilityWindow, 'weekday' | 'start_time' | 'end_time'>,
  b: Pick<AvailabilityWindow, 'weekday' | 'start_time' | 'end_time'>,
): boolean {
  if (a.weekday !== b.weekday) {
    return false;
  }
  const aStart = parseClockSeconds(a.start_time);
  const aEnd = parseClockSeconds(a.end_time);
  const bStart = parseClockSeconds(b.start_time);
  const bEnd = parseClockSeconds(b.end_time);
  if (aStart === null || aEnd === null || bStart === null || bEnd === null) {
    return false;
  }
  return aStart < bEnd && bStart < aEnd;
}

/** Dias (ordenados) em que alguma janela candidata se sobrepõe a uma existente. */
export function conflictingWeekdays(
  existing: AvailabilityWindow[],
  candidates: AvailabilityWindow[],
): number[] {
  const days = new Set<number>();
  for (const candidate of candidates) {
    if (existing.some((window) => windowsOverlap(window, candidate))) {
      days.add(candidate.weekday);
    }
  }
  return [...days].sort((a, b) => a - b);
}

/** Mensagem curta do bloqueio ao adicionar, nomeando os dias conflitantes. */
export function overlapMessage(days: number[]): string {
  const labels = [...new Set(days)]
    .filter(isValidWeekday)
    .sort((a, b) => a - b)
    .map(weekdayLabel);
  if (labels.length === 0) {
    return AVAILABILITY_COPY.overlap;
  }
  const noun = labels.length === 1 ? 'um horário que se sobrepõe' : 'horários que se sobrepõem';
  const verb = labels.length === 1 ? 'já tem' : 'já têm';
  const list =
    labels.length === 1
      ? labels[0]
      : `${labels.slice(0, -1).join(', ')} e ${labels[labels.length - 1]}`;
  return `${list} ${verb} ${noun}.`;
}

export type AddWindowDraft = {
  days: number[];
  start: string;
  end: string;
};

export type AddWindowPlan =
  { ok: true; windows: AvailabilityWindow[] } | { ok: false; error: string };

/**
 * Valida o formulário e planeja a inclusão da mesma janela em todos os dias
 * marcados. Tudo ou nada: se qualquer dia selecionado conflitar, nada é
 * adicionado e a mensagem nomeia os dias em conflito.
 */
export function planAddWindow(
  existing: AvailabilityWindow[],
  draft: AddWindowDraft,
  options: { maxWindows?: number; timezone?: string } = {},
): AddWindowPlan {
  const days = [...new Set(draft.days)].filter(isValidWeekday).sort((a, b) => a - b);
  if (days.length === 0) {
    return { ok: false, error: AVAILABILITY_COPY.noDay };
  }
  const start = normalizeApiTime(draft.start);
  const end = normalizeApiTime(draft.end);
  if (!start || !end) {
    return { ok: false, error: AVAILABILITY_COPY.format };
  }
  if (parseClockSeconds(end)! <= parseClockSeconds(start)!) {
    return { ok: false, error: AVAILABILITY_COPY.order };
  }
  const windows = expandWindow(days, start, end, options.timezone ?? AVAILABILITY_TIME_ZONE);
  const conflictDays = conflictingWeekdays(existing, windows);
  if (conflictDays.length > 0) {
    return { ok: false, error: overlapMessage(conflictDays) };
  }
  const maxWindows = options.maxWindows ?? MAX_AVAILABILITY_WINDOWS;
  if (existing.length + windows.length > maxWindows) {
    return { ok: false, error: AVAILABILITY_COPY.limit };
  }
  return { ok: true, windows };
}

/**
 * Valida a lista inteira antes de salvar. `null` quando pode ir para a API
 * (inclusive lista vazia: o PUT apaga todas as janelas).
 */
export function availabilityProblem(
  windows: AvailabilityWindow[],
  maxWindows: number = MAX_AVAILABILITY_WINDOWS,
): string | null {
  if (windows.length > maxWindows) {
    return AVAILABILITY_COPY.limit;
  }
  for (const window of windows) {
    if (!isValidWeekday(window.weekday)) {
      return AVAILABILITY_COPY.invalidWindow;
    }
    const start = parseClockSeconds(window.start_time);
    const end = parseClockSeconds(window.end_time);
    if (start === null || end === null) {
      return AVAILABILITY_COPY.invalidWindow;
    }
    if (start >= end) {
      return AVAILABILITY_COPY.order;
    }
  }
  for (let i = 0; i < windows.length; i += 1) {
    for (let j = i + 1; j < windows.length; j += 1) {
      if (windowsOverlap(windows[i], windows[j])) {
        return AVAILABILITY_COPY.overlap;
      }
    }
  }
  return null;
}

/** Código de erro de uma falha da API (sem depender da classe ApiError). */
export function availabilityErrorCode(error: unknown): string | null {
  if (error && typeof error === 'object' && 'code' in error) {
    const code = (error as { code?: unknown }).code;
    if (typeof code === 'string') {
      return code;
    }
  }
  return null;
}

/** Traduz `invalid_availability` do servidor; `null` para outros erros. */
export function availabilityFailureMessage(error: unknown): string | null {
  return availabilityErrorCode(error) === 'invalid_availability' ? AVAILABILITY_COPY.server : null;
}

/** Remove a janela pelo índice sem mutar a lista original. */
export function removeWindowAt<T>(windows: T[], index: number): T[] {
  return windows.filter((_, current) => current !== index);
}

/** Adiciona as janelas planejadas à lista existente. */
export function appendWindows(
  existing: AvailabilityWindow[],
  added: AvailabilityWindow[],
): AvailabilityWindow[] {
  return [...existing, ...added];
}

/** Remove várias janelas por índice sem mutar a lista original. */
export function removeWindowsAt<T>(windows: T[], indices: number[]): T[] {
  const remove = new Set(indices);
  return windows.filter((_, index) => !remove.has(index));
}

export type AvailabilityGroup = {
  start_time: string;
  end_time: string;
  timezone: string;
  /** Dias ordenados que compartilham a mesma faixa. */
  days: number[];
  /** Índices das janelas originais que formam o grupo. */
  indices: number[];
};

function compareClock(a: string, b: string): number {
  const left = parseClockSeconds(a);
  const right = parseClockSeconds(b);
  if (left === right) {
    return 0;
  }
  if (left === null) {
    return 1;
  }
  if (right === null) {
    return -1;
  }
  return left - right;
}

/**
 * Agrupa janelas com a mesma faixa (início, fim e fuso) em uma linha só
 * (ex.: `19:00-21:00` + `Seg, Ter, Qua, Qui`). Ordena por horário e dia.
 */
export function groupAvailabilityWindows(windows: AvailabilityWindow[]): AvailabilityGroup[] {
  const groups = new Map<string, AvailabilityGroup>();
  windows.forEach((window, index) => {
    const key = `${window.start_time}|${window.end_time}|${window.timezone}`;
    const current = groups.get(key);
    if (current) {
      current.indices.push(index);
      if (isValidWeekday(window.weekday) && !current.days.includes(window.weekday)) {
        current.days.push(window.weekday);
      }
      return;
    }
    groups.set(key, {
      start_time: window.start_time,
      end_time: window.end_time,
      timezone: window.timezone,
      days: isValidWeekday(window.weekday) ? [window.weekday] : [],
      indices: [index],
    });
  });
  return [...groups.values()]
    .map((group) => ({ ...group, days: [...group.days].sort((a, b) => a - b) }))
    .sort(
      (a, b) =>
        compareClock(a.start_time, b.start_time) ||
        compareClock(a.end_time, b.end_time) ||
        (a.days[0] ?? 8) - (b.days[0] ?? 8) ||
        a.timezone.localeCompare(b.timezone),
    );
}

/** Linha agrupada: `19:00-21:00 · Seg, Ter, Qua, Qui`. */
export function formatAvailabilityGroup(group: {
  start_time: string;
  end_time: string;
  days: number[];
}): string {
  const range = formatWindowLabel(group);
  const days = formatWeekdayList(group.days);
  return days ? `${range} · ${days}` : range;
}

/** Resumo de várias janelas para exibição compacta (ex.: na fila ativa). */
export function formatAvailabilitySummary(windows: AvailabilityWindow[]): string {
  return groupAvailabilityWindows(windows)
    .map((group) => formatAvailabilityGroup(group))
    .join('; ');
}

/** Preenche o campo HH:MM do formulário a partir de um horário da API. */
export function clockInput(value: string): string {
  const seconds = parseClockSeconds(value);
  if (seconds === null) {
    return value;
  }
  return `${pad2(Math.floor(seconds / 3600))}:${pad2(Math.floor((seconds % 3600) / 60))}`;
}

/**
 * Substitui as janelas indicadas por `indices` pela faixa digitada, sem tocar
 * nas demais. Valida sobreposição contra as janelas que ficam, nomeando os
 * dias em conflito. Usado ao editar um grupo ou ao "Aplicar a outros dias".
 */
export function planReplaceWindows(
  existing: AvailabilityWindow[],
  indices: number[],
  draft: AddWindowDraft,
  options: { maxWindows?: number; timezone?: string } = {},
): AddWindowPlan {
  const remove = new Set(
    indices.filter((index) => Number.isInteger(index) && index >= 0 && index < existing.length),
  );
  const base = existing.filter((_, index) => !remove.has(index));
  const plan = planAddWindow(base, draft, options);
  if (!plan.ok) {
    return plan;
  }
  return { ok: true, windows: [...base, ...plan.windows] };
}
