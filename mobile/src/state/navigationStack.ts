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
