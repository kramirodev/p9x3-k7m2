import * as SecureStore from 'expo-secure-store';

import { parseCepHistory, serializeCepHistory, type CepHistoryEntry } from './cep';

/** Histórico local da busca por CEP; nunca vai para o servidor. */
export const CEP_HISTORY_KEY = 'joga.cep.history';

/** Leitura tolerante: aparelho sem SecureStore ou valor inválido cai em lista vazia. */
export async function loadCepHistory(): Promise<CepHistoryEntry[]> {
  try {
    return parseCepHistory(await SecureStore.getItemAsync(CEP_HISTORY_KEY));
  } catch {
    return [];
  }
}

/** Persiste a lista já montada pela tela; nunca cresce além do limite local. */
export async function saveCepHistory(entries: readonly CepHistoryEntry[]): Promise<void> {
  try {
    await SecureStore.setItemAsync(CEP_HISTORY_KEY, serializeCepHistory(entries));
  } catch {
    // Preferência local apenas; a busca continua funcionando sem histórico.
  }
}

export async function clearCepHistory(): Promise<void> {
  try {
    await SecureStore.deleteItemAsync(CEP_HISTORY_KEY);
  } catch {
    // Sem persistência local não há o que limpar.
  }
}
