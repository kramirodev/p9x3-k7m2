import type { Params } from './context';

/**
 * Identidade da pilha de navegação.
 *
 * A chave React é o `uid`, nunca `id + params`: a mesma tela pode ser
 * empilhada duas vezes com os mesmos parâmetros (ex.: `queue-search`) e
 * `id + params` geraria duas chaves iguais.
 */
export type StackEntry = { uid: string; id: string; params: Params };

let sequence = 0;

export function createStackEntry(id: string, params?: Params): StackEntry {
  sequence += 1;
  return { uid: `stack-${sequence}`, id, params: params ?? {} };
}

export function sameParams(left: Params, right: Params): boolean {
  const leftKeys = Object.keys(left).sort();
  const rightKeys = Object.keys(right).sort();
  if (leftKeys.length !== rightKeys.length) {
    return false;
  }
  return leftKeys.every((key, index) => key === rightKeys[index] && left[key] === right[key]);
}

/** `false` quando a navegação só repetiria o topo atual. */
export function shouldPush(
  current: StackEntry | null | undefined,
  id: string,
  params?: Params,
): boolean {
  if (!current) {
    return true;
  }
  return !(current.id === id && sameParams(current.params, params ?? {}));
}

/**
 * Pilha até a rota já existente mais abaixo (ex.: voltar do fluxo de CEP para
 * o passo 4 da fila). Sem `params`, casa só pelo id; com `params`, exige os
 * mesmos parâmetros. Devolve `null` quando a rota não está na pilha.
 */
export function popToEntry(
  entries: readonly StackEntry[],
  id: string,
  params?: Params,
): StackEntry[] | null {
  const index = entries.findIndex(
    (entry) => entry.id === id && (params === undefined || sameParams(entry.params, params)),
  );
  if (index < 0) {
    return null;
  }
  return entries.slice(0, index + 1);
}

/**
 * Seleção de aba: a aba escolhida (atual ou vinda de outra) sempre volta para
 * a raiz `[root]`, sem reter telas antigas daquela aba. As demais pilhas ficam
 * intactas.
 */
export function resetTabStack<K extends string>(
  stacks: Record<K, StackEntry[]>,
  tab: K,
  root: string,
): Record<K, StackEntry[]> {
  return { ...stacks, [tab]: [createStackEntry(root)] };
}

/**
 * Rotas públicas/pré-login. Elas não contam como navegação pós-login quando a
 * sessão nasce (cadastro/login): a pilha pública é descartada. Rotas fora
 * deste conjunto (onboarding 1–3, home e demais telas do app) são preservadas
 * para o efeito de sessão não apagar o destino que o fluxo acabou de abrir.
 */
export const PRE_LOGIN_ROUTES: ReadonlySet<string> = new Set([
  'welcome',
  'login',
  'login-email',
  'signup-email',
  'email-code',
  'signup-password',
  'signup-phone',
  'otp',
  'passkey',
  'recovery',
  'forgot-password',
  'reset-password',
  'terms',
  'phone-change',
  'session-expired',
  'passkey-unsupported',
  'otp-error',
  'signup-google',
]);

/**
 * Pilha da aba ativa quando a sessão passa a existir. Se o fluxo já abriu uma
 * rota pós-login (ex.: `home` no login ou `onboarding-1` no cadastro), preserva
 * a partir da primeira rota pós-login; se só há rotas públicas, cai no fallback
 * (`home`). Nunca mantém telas públicas abaixo de uma rota autenticada.
 */
export function preservePostLoginStack(
  previousStack: readonly StackEntry[] | null | undefined,
  fallbackStack: StackEntry[],
): StackEntry[] {
  if (!previousStack || previousStack.length === 0) {
    return fallbackStack;
  }
  const start = previousStack.findIndex((entry) => !PRE_LOGIN_ROUTES.has(entry.id));
  if (start < 0) {
    return fallbackStack;
  }
  return previousStack.slice(start);
}

/**
 * Transição de sessão do Shell:
 * - logout/expiração (`signedIn=false`) sempre volta para as pilhas públicas
 *   (`welcome` na aba inicial);
 * - login/cadastro (`signedIn=true`) preserva a rota pós-login já aberta
 *   (`onboarding-1/2/3`, `home` etc.) e só usa as pilhas de `home` como fallback
 *   quando o fluxo ainda está numa rota pública ou vazio.
 */
export function resolveAuthTransitionStacks<K extends string>(input: {
  activeTabKey: K;
  signedIn: boolean;
  previous: Record<K, StackEntry[]>;
  signedInFallback: Record<K, StackEntry[]>;
  signedOutFallback: Record<K, StackEntry[]>;
}): Record<K, StackEntry[]> {
  if (!input.signedIn) {
    return input.signedOutFallback;
  }
  const active = input.previous[input.activeTabKey] ?? [];
  const fallback = input.signedInFallback[input.activeTabKey] ?? [];
  return {
    ...input.signedInFallback,
    [input.activeTabKey]: preservePostLoginStack(active, fallback),
  };
}

/**
 * Cadeia de `parent` até a raiz, em ordem de empilhamento.
 *
 * Usada quando uma tela é aberta por rota global (deep link, notificação,
 * tutorial): empilhar a origem antes dela dá destino ao voltar do header. Pais
 * ausentes e ciclos são ignorados; a rota pedida nunca entra na cadeia.
 */
export function parentChain(id: string, parentOf: (route: string) => string | undefined): string[] {
  const chain: string[] = [];
  const seen = new Set<string>([id]);
  let cursor = parentOf(id);
  while (cursor && !seen.has(cursor)) {
    chain.unshift(cursor);
    seen.add(cursor);
    cursor = parentOf(cursor);
  }
  return chain;
}
