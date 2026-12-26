/**
 * Warm-up do tutorial guiado na primeira abertura da conta (Q-171).
 *
 * Módulo puro: recebe as tarefas (já ligadas aos loaders do app) e garante um
 * teto total. Nada aqui monta tela ou altera estado do React; o `Shell` apenas
 * mantém o `BrandLoader` até o warm-up terminar ou o teto vencer.
 *
 * O teto existe para o loader nunca ficar preso: se a rede/um loader demorar,
 * o app abre e o tutorial segue com o gate por passo (espera curta + fallback
 * sem furo).
 */

export const TUTORIAL_WARMUP_BUDGET_MS = 4000;

/** Categorias de dados das telas do tutorial, disparadas em paralelo. */
export const TUTORIAL_WARMUP_TASK_IDS = [
  'profile',
  'catalog',
  'queue',
  'lobbies',
  'friends',
  'season',
  'wallet',
] as const;

export type TutorialWarmupTaskId = (typeof TUTORIAL_WARMUP_TASK_IDS)[number];

export type TutorialWarmupTask = {
  id: TutorialWarmupTaskId;
  run: () => Promise<unknown>;
};

export type TutorialWarmupResult = {
  /** `true` quando o teto venceu antes de todas as tarefas assentarem. */
  timedOut: boolean;
  settled: TutorialWarmupTaskId[];
  pending: TutorialWarmupTaskId[];
};

/**
 * Dispara todas as tarefas ao mesmo tempo e resolve quando todas assentam ou
 * quando `budgetMs` vence — o que vier primeiro. Nunca rejeita: falha de uma
 * tarefa não impede as outras nem segura o loader.
 */
export function runTutorialWarmup(
  tasks: readonly TutorialWarmupTask[],
  budgetMs: number = TUTORIAL_WARMUP_BUDGET_MS,
): Promise<TutorialWarmupResult> {
  return new Promise((resolve) => {
    const settled = new Set<TutorialWarmupTaskId>();
    let done = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const finish = (timedOut: boolean) => {
      if (done) {
        return;
      }
      done = true;
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      resolve({
        timedOut,
        settled: tasks.filter((task) => settled.has(task.id)).map((task) => task.id),
        pending: tasks.filter((task) => !settled.has(task.id)).map((task) => task.id),
      });
    };

    const limit = Number.isFinite(budgetMs) ? Math.max(0, budgetMs) : TUTORIAL_WARMUP_BUDGET_MS;
    timer = setTimeout(() => finish(true), limit);

    if (tasks.length === 0) {
      finish(false);
      return;
    }

    void Promise.allSettled(
      tasks.map(async (task) => {
        try {
          await task.run();
        } catch {
          // Falha de rede/endpoint não derruba o warm-up: o gate do passo cobre.
        } finally {
          settled.add(task.id);
        }
      }),
    ).then(() => finish(false));
  });
}
