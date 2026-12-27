import { createContext } from 'react';

/**
 * Controle mínimo de rolagem da tela para o tutorial (Q-189).
 *
 * O `Page` registra o próprio `ScrollView` neste contexto; os `TutorialAnchor`
 * filhos guardam o controlador para o overlay conseguir rolar até uma âncora
 * que existe, mas está fora da dobra.
 */
export type TutorialScrollController = {
  getScrollY: () => number;
  scrollToY: (y: number, animated: boolean) => void;
};

export const TutorialScrollContext = createContext<TutorialScrollController | null>(null);
