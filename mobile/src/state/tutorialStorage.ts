import * as SecureStore from 'expo-secure-store';

import { readTutorialSeen, writeTutorialSeen, type TutorialStore } from './tutorial';

/**
 * Persistência local do tutorial, uma chave por conta.
 *
 * A lógica tolerante (valor inválido, erro de leitura/gravação) fica em
 * `tutorial.ts`, testável em Node; aqui só ligamos o SecureStore.
 */
const store: TutorialStore = {
  getItemAsync: (key) => SecureStore.getItemAsync(key),
  setItemAsync: (key, value) => SecureStore.setItemAsync(key, value),
};

/**
 * Leitura não pode prender o loader inicial para sempre: se o armazenamento
 * não responder em 800 ms, conta como não visto e o app segue (o warm-up e o
 * tutorial têm fallback próprio).
 */
const READ_TIMEOUT_MS = 800;

export function loadTutorialSeen(userId: string): Promise<number | null> {
  return new Promise((resolve) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const finish = (value: number | null) => {
      if (settled) {
        return;
      }
      settled = true;
      if (timer !== null) {
        clearTimeout(timer);
      }
      resolve(value);
    };
    timer = setTimeout(() => finish(null), READ_TIMEOUT_MS);
    readTutorialSeen(store, userId).then(
      (value) => finish(value),
      () => finish(null),
    );
  });
}

export function saveTutorialSeen(userId: string, version?: number): Promise<boolean> {
  return writeTutorialSeen(store, userId, version);
}
