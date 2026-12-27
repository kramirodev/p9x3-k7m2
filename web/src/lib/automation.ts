import type {
  AutomationCycleHealth,
  AutomationHealthResponse,
  AutomationHealthStatus,
  AutomationRoutineHealth,
  AutomationRoutineStatus,
  AutomationRunnerKind,
} from "../types";
import { formatDate } from "./format";

/** Intervalo de atualização da tela de saúde (o servidor é somente leitura). */
export const automationPollInterval = 30_000;

export type AutomationBadgeTone = "success" | "danger" | "warning" | "info" | "muted";

export interface AutomationBadge {
  label: string;
  tone: AutomationBadgeTone;
}

export interface AutomationMoment {
  iso: string | null;
  primary: string;
  secondary: string | null;
}

const ROUTINE_BADGES: Record<AutomationRoutineStatus, AutomationBadge> = {
  finished: { label: "Em dia", tone: "success" },
  failed: { label: "Falhou", tone: "danger" },
  timeout: { label: "Tempo esgotado", tone: "danger" },
  skipped: { label: "Pulada", tone: "warning" },
  running: { label: "Em execução", tone: "info" },
  never: { label: "Nunca rodou", tone: "muted" },
};

const NOTE_BY_REASON: Record<string, string> = {
  provider_not_configured: "Integração de analytics não configurada",
  lock_busy: "Outra execução ainda está em andamento",
  overlap: "Outra execução ainda está em andamento",
  locked: "Outra execução ainda está em andamento",
};

export function overallBadge(status: AutomationHealthStatus): AutomationBadge {
  return status === "ok"
    ? { label: "Tudo em ordem", tone: "success" }
    : { label: "Precisa de atenção", tone: "warning" };
}

function elapsedLabel(fromIso: string, referenceIso: string): string {
  const from = new Date(fromIso).getTime();
  const reference = new Date(referenceIso).getTime();
  if (Number.isNaN(from) || Number.isNaN(reference)) return "";
  const seconds = Math.max(0, Math.round((reference - from) / 1000));
  if (seconds < 60) return "agora";
  if (seconds < 3600) return `há ${Math.round(seconds / 60)} min`;
  if (seconds < 86_400) {
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.round((seconds % 3600) / 60);
    return minutes > 0 ? `há ${hours} h ${minutes} min` : `há ${hours} h`;
  }
  const days = Math.floor(seconds / 86_400);
  return days === 1 ? "há 1 dia" : `há ${days} dias`;
}

export interface AutomationCycleLead {
  title: string;
  detail: string;
  tone: AutomationBadgeTone;
}

/**
 * Manchete única do ciclo, exibida antes das tabelas de rotinas (Q-190).
 * O estado vem do servidor; o texto só resume o ciclo e a última execução.
 */
export function cycleLead(health: AutomationHealthResponse): AutomationCycleLead {
  const { cycle } = health;
  const last = cycle.last_run_at ?? cycle.last_event_at;
  if (cycle.status === "never" || !last) {
    return {
      title: "Sem execução recente",
      detail: "O ciclo automático ainda não rodou.",
      tone: "warning",
    };
  }
  if (cycle.stale) {
    return {
      title: "Sem execução recente",
      detail: `Último sinal em ${formatDate(last)}.`,
      tone: "warning",
    };
  }
  const elapsed = elapsedLabel(last, health.checked_at);
  const detail = elapsed
    ? `Última execução ${elapsed}.`
    : `Última execução em ${formatDate(last)}.`;
  if (health.status === "attention") {
    return { title: "Atenção: rotina atrasada", detail, tone: "warning" };
  }
  return { title: "Ciclo em dia", detail, tone: "success" };
}

/** Badge da rotina: atraso em uma rotina concluída vira `Atrasada`. */
export function routineBadge(routine: AutomationRoutineHealth): AutomationBadge {
  if (routine.status === "finished" && routine.stale) {
    return { label: "Atrasada", tone: "warning" };
  }
  return ROUTINE_BADGES[routine.status] ?? { label: routine.status, tone: "muted" };
}

export function routineNeedsAttention(routine: AutomationRoutineHealth): boolean {
  return routine.status !== "finished" || routine.stale;
}

/**
 * Separa as rotinas do ciclo do worker dedicado. As que precisam de atenção
 * aparecem primeiro, preservando a ordem de execução dentro de cada grupo.
 */
export function splitRoutines(routines: AutomationRoutineHealth[]): {
  cycle: AutomationRoutineHealth[];
  dedicated: AutomationRoutineHealth[];
} {
  const cycle = routines.filter((routine) => routine.runner !== "dedicated");
  return {
    cycle: [
      ...cycle.filter(routineNeedsAttention),
      ...cycle.filter((routine) => !routineNeedsAttention(routine)),
    ],
    dedicated: routines.filter((routine) => routine.runner === "dedicated"),
  };
}

export function runnerLabel(runner: AutomationRunnerKind): string {
  return runner === "dedicated" ? "Dedicado" : "Ciclo";
}

/** Duração curta e legível; `null` quando o último evento não a registrou. */
export function formatDurationMs(durationMs: number | null): string | null {
  if (durationMs === null) return null;
  if (durationMs < 1000) return `${durationMs} ms`;
  const seconds = durationMs / 1000;
  if (seconds < 60) {
    return `${new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 }).format(seconds)} s`;
  }
  const minutes = Math.floor(seconds / 60);
  const rest = Math.round(seconds % 60);
  return rest > 0 ? `${minutes} min ${rest} s` : `${minutes} min`;
}

export function formatIntervalSeconds(seconds: number): string {
  if (seconds >= 60 && seconds % 60 === 0) return `${seconds / 60} min`;
  return `${seconds} s`;
}

export function cycleMoment(cycle: AutomationCycleHealth): AutomationMoment {
  if (cycle.status === "never") {
    return { iso: null, primary: "Sem registro", secondary: null };
  }
  const at = cycle.last_run_at ?? cycle.last_event_at;
  if (!at) {
    return { iso: null, primary: "Sem registro", secondary: null };
  }
  const duration = formatDurationMs(cycle.duration_ms);
  const secondary = [
    cycle.status === "running" ? "Em execução" : null,
    cycle.stale ? "Desatualizado" : null,
    duration ? `Duração de ${duration}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
  return {
    iso: at,
    primary: formatDate(at),
    secondary: secondary || null,
  };
}

export function routineMoment(routine: AutomationRoutineHealth): AutomationMoment {
  if (routine.status === "never") {
    return { iso: null, primary: "Sem registro", secondary: null };
  }
  if (routine.status === "running") {
    const at = routine.last_event_at;
    return {
      iso: at,
      primary: at ? `Em execução desde ${formatDate(at)}` : "Em execução",
      secondary: null,
    };
  }
  const at = routine.last_run_at ?? routine.last_event_at;
  const duration = formatDurationMs(routine.duration_ms);
  if (!at) {
    return { iso: null, primary: "Sem execução registrada", secondary: duration };
  }
  return { iso: at, primary: formatDate(at), secondary: duration };
}

/** Só o código/tipo seguro do erro; mensagem livre e stack ficam no servidor. */
export function routineCode(routine: AutomationRoutineHealth): string | null {
  const code = routine.error_code?.trim();
  return code ? code : null;
}

/**
 * Observação curta derivada apenas de motivos conhecidos. Nunca ecoa texto
 * livre de `details`, para não transformar a tela em vazamento de segredo.
 */
export function routineNote(routine: AutomationRoutineHealth): string | null {
  const details = routine.details ?? {};
  const reason = typeof details.reason === "string" ? details.reason : null;
  if (reason && reason in NOTE_BY_REASON) return NOTE_BY_REASON[reason];
  if (routine.status === "skipped") return "Pulada nesta execução";
  return null;
}

/**
 * Frase única do estado geral, decidido pelo servidor. Conta só as rotinas do
 * ciclo que não concluíram; o worker dedicado não entra no placar.
 */
export function overallSummaryText(health: AutomationHealthResponse): string {
  const { status, cycle, routines } = health;
  const at = cycle.last_run_at ?? cycle.last_event_at;

  if (status === "ok") {
    return at ? `Último ciclo concluído em ${formatDate(at)}.` : "O ciclo automático está em dia.";
  }

  const parts: string[] = [];
  if (cycle.status === "never") {
    parts.push("O ciclo automático ainda não rodou.");
  } else if (cycle.stale) {
    parts.push(
      at
        ? `Sem sinal de ciclo desde ${formatDate(at)}.`
        : "O ciclo automático está sem sinal recente.",
    );
  } else if (cycle.status !== "finished") {
    const label =
      cycle.status === "failed"
        ? "falhou"
        : cycle.status === "timeout"
          ? "excedeu o tempo"
          : cycle.status === "running"
            ? "está em execução"
            : "foi pulado";
    parts.push(at ? `O último ciclo ${label} em ${formatDate(at)}.` : `O último ciclo ${label}.`);
  }

  const attentionCount = routines.filter(
    (routine) => routine.runner !== "dedicated" && routine.status !== "finished",
  ).length;
  if (attentionCount > 0) {
    parts.push(
      attentionCount === 1
        ? "1 rotina do ciclo precisa de atenção."
        : `${attentionCount} rotinas do ciclo precisam de atenção.`,
    );
  }
  if (parts.length === 0) {
    parts.push("O servidor marcou o ciclo como atenção.");
  }
  return parts.join(" ");
}
