import {
  useCallback,
  useContext,
  useEffect,
  useRef,
  type ComponentRef,
  type PropsWithChildren,
} from 'react';
import { type StyleProp, View, type ViewStyle } from 'react-native';

import { ScreenActiveContext } from '../state/context';
import { tutorialAnchorScrollDelta, type TutorialRect } from './tutorialGeometry';
import { TutorialScrollContext, type TutorialScrollController } from './tutorialScroll';

/**
 * Registro de alvos do tutorial.
 *
 * As telas continuam montadas na pilha, então um `TutorialAnchor` pode
 * registrar um id de uma tela que está atrás. O overlay só considera a
 * instância da tela ativa/topo (`ScreenActiveContext`) e, mesmo assim, só
 * aceita o retângulo se ele estiver dentro da janela e acima da tab bar.
 *
 * Além do registro/desregistro, o alvo emite quando o próprio layout muda
 * (`onLayout`), para o overlay remedir posição/tamanho sem depender de um
 * temporizador fixo.
 */
export type TutorialAnchorRect = TutorialRect & { id: string };

type AnchorNode = ComponentRef<typeof View>;

type AnchorEntry = {
  node: AnchorNode;
  active: boolean;
  scroll: TutorialScrollController | null;
};

const nodes = new Map<string, Set<AnchorEntry>>();
const listeners = new Set<() => void>();
/** Skeletons montados na tela ativa (gate de prontidão do passo). */
const skeletons = new Set<symbol>();

function emit() {
  for (const listener of listeners) {
    listener();
  }
}

export function subscribeTutorialAnchors(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Registra um skeleton da tela ativa. O `SkeletonSwap` chama isto enquanto o
 * placeholder está montado e a tela é o topo da pilha; sem skeleton ativo o
 * gate do tutorial pode abrir o furo.
 */
export function registerTutorialSkeleton(token: symbol): () => void {
  skeletons.add(token);
  emit();
  return () => {
    if (skeletons.delete(token)) {
      emit();
    }
  };
}

export function hasTutorialSkeleton(): boolean {
  return skeletons.size > 0;
}

export function TutorialAnchor({
  id,
  style,
  children,
}: PropsWithChildren<{ id: string; style?: StyleProp<ViewStyle> }>) {
  const ref = useRef<AnchorNode>(null);
  const active = useContext(ScreenActiveContext);
  const scroll = useContext(TutorialScrollContext);
  const entryRef = useRef<AnchorEntry | null>(null);

  useEffect(() => {
    const node = ref.current;
    if (!node) {
      return;
    }
    const entry: AnchorEntry = { node, active, scroll };
    entryRef.current = entry;
    let set = nodes.get(id);
    if (!set) {
      set = new Set();
      nodes.set(id, set);
    }
    set.add(entry);
    emit();
    return () => {
      const currentSet = nodes.get(id);
      if (currentSet) {
        currentSet.delete(entry);
        if (currentSet.size === 0) {
          nodes.delete(id);
        }
      }
      if (entryRef.current === entry) {
        entryRef.current = null;
      }
      emit();
    };
  }, [active, id, scroll]);

  const onLayout = useCallback(() => {
    // Posição/tamanho do alvo mudou: o overlay converte de novo.
    emit();
  }, []);

  return (
    // No Android, uma View sem estilo próprio pode ser achatada e perder a
    // medição; `collapsable={false}` garante um nó real para `measureInWindow`.
    <View ref={ref} collapsable={false} style={style} onLayout={onLayout}>
      {children}
    </View>
  );
}

/** `measureInWindow` com timeout: nó desanexado nunca deixa a promessa presa. */
function measureInWindow(node: AnchorNode, timeoutMs: number): Promise<TutorialRect | null> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value: TutorialRect | null) => {
      if (settled) {
        return;
      }
      settled = true;
      resolve(value);
    };
    const timer = setTimeout(() => finish(null), timeoutMs);
    node.measureInWindow((x, y, width, height) => {
      clearTimeout(timer);
      finish(width > 0 && height > 0 ? { x, y, width, height } : null);
    });
  });
}

/** Mede o próprio container do overlay (origem da conversão das âncoras). */
export function measureTutorialView(
  node: AnchorNode | null,
  timeoutMs = 250,
): Promise<TutorialRect | null> {
  return node ? measureInWindow(node, timeoutMs) : Promise.resolve(null);
}

function activeEntry(id: string): AnchorEntry | null {
  const set = nodes.get(id);
  if (!set) {
    return null;
  }
  for (const entry of set) {
    if (entry.active) {
      return entry;
    }
  }
  return null;
}

/**
 * Mede as âncoras da tela ativa na ordem de preferência; a primeira válida
 * vence no overlay. Instâncias de telas escondidas atrás na pilha são ignoradas.
 */
export async function measureTutorialAnchors(
  ids: readonly string[],
  timeoutMs = 250,
): Promise<TutorialAnchorRect[]> {
  const measured = await Promise.all(
    ids.map(async (id) => {
      const entry = activeEntry(id);
      if (!entry) {
        return null;
      }
      const rect = await measureInWindow(entry.node, timeoutMs);
      return rect ? { id, ...rect } : null;
    }),
  );
  return measured.filter((rect): rect is TutorialAnchorRect => rect !== null);
}

/**
 * Pede à tela da âncora (quando o `Page` registrou o próprio `ScrollView`) que
 * role até centralizá-la na área útil. Devolve `true` quando a rolagem foi
 * pedida; sem controlador ou sem deslocamento vertical possível, devolve
 * `false` para o overlay seguir com o fallback seguro.
 */
export function scrollTutorialAnchorIntoView(
  id: string,
  anchor: TutorialRect,
  options: { overlay: TutorialRect; usableHeight: number; animated: boolean },
): boolean {
  const entry = activeEntry(id);
  if (!entry?.scroll) {
    return false;
  }
  const delta = tutorialAnchorScrollDelta(options.overlay, anchor, options.usableHeight);
  if (delta === null) {
    return false;
  }
  entry.scroll.scrollToY(entry.scroll.getScrollY() + delta, options.animated);
  return true;
}
