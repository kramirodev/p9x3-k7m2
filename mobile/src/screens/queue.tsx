import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, BackHandler, Pressable, View } from 'react-native';

import { api, describeApiError, ApiError } from '../api/client';
import type {
  MyRating,
  Profile,
  QueueCourtPreference,
  QueueEntry,
  QueueLevel,
  QueueMode,
  Sport,
} from '../api/types';
import { useEntryPerf } from '../perf/useEntryPerf';
import { useApp } from '../state/app';
import { BETA_COURT_NOTICE, betaCourtBlocked, betaCourtForSearch } from '../state/betaCourt';
import { eloFromProgress } from '../state/elo';
import { useNav, useTheme } from '../state/context';
import {
  QUEUE_COURT_OPTIONS,
  QUEUE_LEVELS,
  QUEUE_MODES,
  buildSelection,
  buildSelectionPayload,
  draftMatchesIntent,
  emptySelection,
  entryMode,
  formatLabelFromCatalog,
  isFormatSelected,
  isQueueLevel,
  levelLabel,
  modeLabel,
  oldestCreatedAt,
  payloadFromEntries,
  pruneSelectionToFormats,
  queueContinuity,
  queueFailureMessage,
  queuePrerequisites,
  selectionAfterCatalogRefresh,
  selectionCount,
  selectionError,
  selectionFromEntries,
  selectionItemsError,
  selectionPairs,
  withCourt,
  withFormatToggled,
  withModeToggled,
  withSportDefaults,
  withoutRanked,
  type QueuePrerequisite,
  type QueueSelection,
} from '../state/queueState';
import {
  QUEUE_WIZARD_TITLES,
  clampWizardStep,
  defaultCasualLevel,
  mergeSelectedSports,
  nextWizardStep,
  previousWizardStep,
  wizardProgress,
  type QueueWizardStep,
} from '../state/queueWizard';
import { useActiveInterval } from '../state/useActiveInterval';
import { courtLabel, elapsed, timeOnly } from '../ui/datetime';
import { AvailabilityEditor } from '../ui/AvailabilityEditor';
import {
  AVAILABILITY_COPY,
  formatAvailabilitySummary,
  type AvailabilityWindow,
} from '../ui/availability';
import { Appear } from '../ui/Appear';
import {
  Badge,
  Btn,
  BtnRow,
  Card,
  CardHeader,
  Chip,
  ChipRow,
  EmptyState,
  LoadingState,
  Notice,
  Page,
  Progress,
  Row,
  TextBtn,
  Txt,
} from '../ui/kit';
import { duration, easing, motionDuration, useReducedMotion } from '../ui/motion';
import { SkeletonSwap } from '../ui/SkeletonTransition';
import { PulseDot } from '../ui/PulseDot';
import { AuthHead } from '../ui/editorial';
import { Icon } from '../ui/icons';
import { Text } from '../ui/text';
import { TutorialAnchor } from '../ui/tutorialAnchors';

type QueueView = 'overview' | 'edit';

type QueueDraft = {
  selection: QueueSelection;
  step?: QueueWizardStep;
  casualLevel?: QueueLevel;
  windows?: AvailabilityWindow[];
};

const RADIUS_OPTIONS = [5, 10, 25, 30] as const;

/**
 * Rascunho da seleção ainda não confirmada. Vive só em memória: sair da tela
 * (inclusive pelo back do Android) não descarta a escolha do usuário, mas nada
 * é enviado ao servidor sem o toque em "Confirmar busca".
 */
let queueDraft: QueueDraft | null = null;

/**
 * O rascunho só volta quando ainda tem o que retomar e continua de acordo com
 * a intenção de entrada. Um rascunho de outra modalidade não pode reabrir a
 * busca com o filtro de esporte de uma seleção anterior.
 */
function resumableDraft(draft: QueueDraft | null, intent: unknown): QueueDraft | null {
  if (!draft) {
    return null;
  }
  if (draft.selection.formats.length === 0) {
    return null;
  }
  return draftMatchesIntent(draft.selection, intent) ? draft : null;
}

function formatName(catalog: readonly Sport[], formatId: string): string {
  return formatLabelFromCatalog(catalog, formatId);
}

function modesLabel(modes: readonly QueueMode[]): string {
  const selected = QUEUE_MODES.filter((mode) => modes.includes(mode));
  return selected.length > 0 ? selected.map(modeLabel).join(' e ') : 'Escolha ao menos um';
}

function entryLevelDetail(entry: QueueEntry): string {
  return entryMode(entry) === 'casual' && isQueueLevel(entry.level)
    ? ` · ${levelLabel(entry.level)}`
    : '';
}

/** Ranqueada mostra divisão/MMR; nunca nível. */
function rankedDetail(rating: MyRating | undefined): string {
  if (!rating) {
    return 'Definida pelo seu histórico';
  }
  return rating.provisional
    ? 'EM COLOCAÇÃO'
    : eloFromProgress(rating.division, rating.progress, false).label;
}

function ConfigLine({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
      <Txt variant="tiny" style={{ width: 86 }}>
        {label}
      </Txt>
      <Txt variant="tiny" weight="800" align="right" style={{ flex: 1, minWidth: 0 }}>
        {value}
      </Txt>
    </View>
  );
}

function SportConfigCard({
  formatId,
  catalog,
  modes,
  court,
  courtDisabled,
  rating,
  kept,
  removed,
  onModeToggle,
  onCourtChange,
}: {
  formatId: string;
  catalog: readonly Sport[];
  modes: readonly QueueMode[];
  court: QueueCourtPreference | undefined;
  courtDisabled: boolean;
  rating: MyRating | undefined;
  kept: QueueEntry[];
  removed: QueueEntry[];
  onModeToggle: (mode: QueueMode) => void;
  onCourtChange: (court: QueueCourtPreference) => void;
}) {
  const ranked = modes.includes('ranked');
  const name = formatName(catalog, formatId);
  return (
    <Card>
      <Txt variant="lead" weight="800">
        {name}
      </Txt>
      <Txt variant="label" style={{ marginTop: 10 }}>
        Modos
      </Txt>
      <ChipRow style={{ marginTop: 8 }}>
        {QUEUE_MODES.map((mode) => (
          <Chip
            key={mode}
            on={modes.includes(mode)}
            accessibilityLabel={`${modeLabel(mode)} em ${name}`}
            onPress={() => onModeToggle(mode)}
          >
            {modeLabel(mode)}
          </Chip>
        ))}
      </ChipRow>
      <Txt variant="tiny" style={{ marginTop: 6 }}>
        {modesLabel(modes)}
      </Txt>
      {ranked ? (
        <View style={{ marginTop: 8, gap: 2 }}>
          <Txt variant="tiny">Ranqueada · {rankedDetail(rating)}</Txt>
          <Txt variant="tiny">A ranqueada usa sua divisão e compatibilidade; não há nível.</Txt>
        </View>
      ) : null}
      <View style={{ marginTop: 12, gap: 6 }}>
        <Txt variant="label">Quadra</Txt>
        <ChipRow>
          {QUEUE_COURT_OPTIONS.map((option) => {
            const blocked = betaCourtBlocked(option);
            return (
              <Chip
                key={option}
                on={court === option}
                disabled={courtDisabled}
                blocked={blocked}
                accessibilityLabel={`Quadra de ${name}: ${courtLabel(option)}${
                  blocked ? '. Indisponível nesta versão' : ''
                }`}
                onPress={blocked ? undefined : () => onCourtChange(option)}
              >
                {courtLabel(option)}
              </Chip>
            );
          })}
        </ChipRow>
      </View>
      <View style={{ marginTop: 12, gap: 8 }}>
        {kept.map((entry) => (
          <ConfigLine
            key={`kept-${entry.id}`}
            label="Busca ativa"
            value={`${modeLabel(entryMode(entry))} continua · desde ${timeOnly(entry.created_at)}`}
          />
        ))}
        {removed.map((entry) => (
          <ConfigLine
            key={`removed-${entry.id}`}
            label="Ao confirmar"
            value={`${modeLabel(entryMode(entry))} será cancelada`}
          />
        ))}
      </View>
    </Card>
  );
}

/** Checklist do que falta para liberar o CTA da fila; ação leva direto à correção. */
function QueuePrerequisiteList({
  items,
  onAction,
}: {
  items: QueuePrerequisite[];
  onAction: (action: NonNullable<QueuePrerequisite['action']>) => void;
}) {
  const { palette } = useTheme();
  if (items.length === 0) {
    return null;
  }
  return (
    <Card tone="flat">
      <CardHeader
        variant="label"
        title="Falta para entrar na fila"
        badge={<Badge>{items.length}</Badge>}
      />
      <View style={{ marginTop: 8, gap: 8 }}>
        {items.map((item) => (
          <View key={item.code} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}>
            <Icon name="alert" size={15} color={palette.limeDeep} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={{ fontSize: 13, lineHeight: 18, color: palette.ink }}>
                {item.message}
              </Text>
              {item.action ? (
                <Pressable
                  onPress={() => onAction(item.action as NonNullable<QueuePrerequisite['action']>)}
                  accessibilityRole="button"
                  style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1, marginTop: 3 })}
                >
                  <Text
                    style={{
                      fontSize: 12.5,
                      lineHeight: 17,
                      fontWeight: '800',
                      color: palette.limeDeep,
                    }}
                  >
                    {item.action === 'region'
                      ? 'Definir região →'
                      : item.action === 'availability'
                        ? 'Editar disponibilidade →'
                        : 'Completar modalidades →'}
                  </Text>
                </Pressable>
              ) : null}
            </View>
          </View>
        ))}
      </View>
    </Card>
  );
}

/** Linha única de uma busca ativa: formato, modo, nível, horário e tempo. */
function ActiveEntryRow({
  entry,
  catalog,
  now,
  profileAvailability,
  onCancel,
  cancelDisabled = false,
}: {
  entry: QueueEntry;
  catalog: readonly Sport[];
  now: Date;
  profileAvailability: readonly AvailabilityWindow[];
  onCancel?: () => void;
  cancelDisabled?: boolean;
}) {
  const { palette } = useTheme();
  const windows = entry.availability?.length ? entry.availability : profileAvailability;
  const schedule =
    windows.length > 0 ? formatAvailabilitySummary([...windows]) : AVAILABILITY_COPY.entryFallback;
  const name = formatName(catalog, entry.format_id);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12 }}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text
          numberOfLines={2}
          style={{ fontSize: 14, lineHeight: 19, fontWeight: '800', color: palette.ink }}
        >
          {name} · {modeLabel(entryMode(entry))}
          {entryLevelDetail(entry)}
        </Text>
        <Text
          numberOfLines={2}
          style={{ fontSize: 12, lineHeight: 17, color: palette.muted, marginTop: 2 }}
        >
          {schedule}
        </Text>
        {onCancel ? (
          <TextBtn
            dense
            muted
            disabled={cancelDisabled}
            onPress={onCancel}
            accessibilityLabel={`Cancelar busca de ${name} ${modeLabel(entryMode(entry))}`}
          >
            Cancelar busca
          </TextBtn>
        ) : null}
      </View>
      <Text
        style={{
          fontSize: 15,
          fontWeight: '800',
          color: palette.ink,
          fontVariant: ['tabular-nums'],
        }}
      >
        {elapsed(entry.created_at, now)}
      </Text>
    </View>
  );
}

export function QueueScreen() {
  const nav = useNav();
  const { palette } = useTheme();
  const {
    catalog,
    profile,
    ratings,
    primaryFormatId,
    loadRating,
    loadCatalog,
    loadProfile,
    applyProfile,
    session,
    queue,
    matchedEntry,
    replaceQueue,
    loadQueue,
    clearQueueNotice,
    queueNotice,
  } = useApp();
  const initialModes = useMemo<QueueMode[]>(
    () => (nav.params.mode === 'ranked' ? ['ranked'] : ['casual']),
    [nav.params.mode],
  );
  // Lido uma única vez, no primeiro render: o rascunho sobrevive à saída da
  // tela sem virar fonte de verdade do servidor. Rascunho de outra intenção
  // (ou vazio) é descartado para não repetir a seleção anterior.
  const [mountDraft] = useState<QueueDraft | null>(() => {
    const stored = queueDraft;
    // Quem chega pela busca ativa edita a fila confirmada, não um rascunho
    // antigo: a fila vence a seleção anterior (mesma regra do 2A).
    const resumed =
      nav.params.from === 'queue-search' && queue.length > 0
        ? null
        : resumableDraft(stored, nav.params.mode);
    if (stored && !resumed) {
      queueDraft = null;
    }
    return resumed;
  });
  const [view, setView] = useState<QueueView>(() =>
    mountDraft || nav.params.from === 'queue-search' ? 'edit' : 'overview',
  );
  // A seleção exibida é sempre podada pelo catálogo atual; um esporte que
  // saiu de `/sports` não volta como chip invisível nem chega ao `PUT`.
  const [rawSelection, setSelection] = useState<QueueSelection>(
    () => mountDraft?.selection ?? emptySelection(),
  );
  const [wizardStep, setWizardStep] = useState<QueueWizardStep>(() =>
    clampWizardStep(mountDraft?.step ?? 1),
  );
  // O nível casual é escolhido uma vez e vale para todos os esportes. `null` é
  // "ainda não escolheu": o default vem do perfil do formato principal, da fila
  // ativa e do perfil; o fallback `intermediate` evita travar o confirmar.
  const [casualChoice, setCasualChoice] = useState<QueueLevel | null>(() => {
    const draft =
      mountDraft?.casualLevel ??
      mountDraft?.selection.formats
        .map((formatId) => mountDraft.selection.byFormat[formatId]?.level)
        .find((level) => isQueueLevel(level));
    return isQueueLevel(draft) ? draft : null;
  });
  const casualLevel = useMemo(
    () =>
      casualChoice ??
      defaultCasualLevel([
        ...queue.map((entry) => entry.level),
        profile?.sports.find((sport) => sport.format_id === primaryFormatId)?.level,
        ...(profile?.sports ?? []).map((sport) => sport.level),
      ]),
    [casualChoice, primaryFormatId, profile, queue],
  );
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [syncing, setSyncing] = useState(() => !!session);
  const [syncError, setSyncError] = useState(false);
  const [profileFailed, setProfileFailed] = useState(false);
  const [profileTick, setProfileTick] = useState(0);
  const [catalogLoading, setCatalogLoading] = useState(() => catalog.length === 0);
  const [failure, setFailure] = useState<{ code: string; message: string } | null>(null);
  const [now, setNow] = useState(() => new Date());
  const touched = useRef(!!mountDraft);
  const synced = useRef(false);
  const [localWindows, setLocalWindows] = useState<AvailabilityWindow[]>(
    () => mountDraft?.windows ?? profile?.availability ?? [],
  );
  const windowsTouched = useRef(Boolean(mountDraft?.windows));
  const [availabilityDirty, setAvailabilityDirty] = useState(Boolean(mountDraft?.windows));
  const [availabilityFailed, setAvailabilityFailed] = useState(false);
  const [availabilitySaving, setAvailabilitySaving] = useState(false);
  const availabilityRequest = useRef(0);
  const [radiusBusy, setRadiusBusy] = useState(false);
  const [radiusFailed, setRadiusFailed] = useState<number | null>(null);

  const formats = useMemo(() => catalog.flatMap((sport) => sport.formats), [catalog]);
  const optionById = useMemo(
    () => new Map(formats.map((format) => [format.id, format])),
    [formats],
  );
  const catalogFormatIds = useMemo(() => new Set(optionById.keys()), [optionById]);
  const selection = useMemo(
    () => pruneSelectionToFormats(rawSelection, catalogFormatIds),
    [catalogFormatIds, rawSelection],
  );
  const catalogBusy = catalogLoading && formats.length === 0;

  const retryCatalog = useCallback(async () => {
    setCatalogLoading(true);
    try {
      await loadCatalog();
    } catch (cause) {
      if (__DEV__) {
        console.warn('Falha ao carregar /sports', describeApiError(cause));
      }
    } finally {
      setCatalogLoading(false);
    }
  }, [loadCatalog]);

  // Ao abrir a fila, o próprio cache decide se há rede: dentro do TTL de 5 min
  // é um hit local; vencido, devolve o snapshot e revalida em segundo plano.
  // Roda uma vez por montagem (loadCatalog é estável), sem loop nem polling.
  useEffect(() => {
    let active = true;
    loadCatalog()
      .catch((cause) => {
        if (__DEV__) {
          console.warn('Falha ao carregar /sports', describeApiError(cause));
        }
      })
      .finally(() => {
        if (active) {
          setCatalogLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [loadCatalog]);

  const reloadQueue = useCallback(async () => {
    setSyncing(true);
    setSyncError(false);
    try {
      await loadQueue();
      setNow(new Date());
    } catch (cause) {
      setSyncError(true);
      if (__DEV__) {
        console.warn('GET /matchmaking/queue falhou', describeApiError(cause));
      }
    } finally {
      setSyncing(false);
    }
  }, [loadQueue]);

  // Perfil é a fonte do default da quadra. Se ainda não chegou, tenta de novo
  // aqui; falha vira aviso com retry, nunca `ANY` silencioso.
  useEffect(() => {
    if (profile || !session) {
      return;
    }
    let active = true;
    loadProfile()
      .then(() => {
        if (active) {
          setProfileFailed(false);
        }
      })
      .catch(() => {
        if (active) {
          setProfileFailed(true);
        }
      });
    return () => {
      active = false;
    };
  }, [loadProfile, profile, profileTick, session]);

  // Reconcilia com o servidor ao montar; a lista exibida nunca vem de
  // `nav.params` nem da seleção local.
  useEffect(() => {
    if (!session) {
      queueDraft = null;
      return;
    }
    if (synced.current) {
      return;
    }
    synced.current = true;
    void reloadQueue();
  }, [reloadQueue, session]);

  // A seleção local só adota o servidor enquanto o usuário não mexeu. Com
  // fila ativa, o fluxo abre no resumo; a edição parte das entradas reais.
  useEffect(() => {
    if (touched.current) {
      return;
    }
    if (queue.length > 0) {
      const fromQueue = selectionFromEntries(queue);
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setSelection(
        buildSelection(
          fromQueue.formats.filter((id) => optionById.has(id)),
          fromQueue.byFormat,
        ),
      );
      return;
    }
    setSelection((current) => {
      if (current.formats.length > 0) {
        return current;
      }
      if (primaryFormatId && optionById.has(primaryFormatId)) {
        return buildSelection([primaryFormatId], {
          [primaryFormatId]: { modes: initialModes },
        });
      }
      if (formats.length > 0) {
        return buildSelection([formats[0].id], { [formats[0].id]: { modes: initialModes } });
      }
      return current;
    });
  }, [formats, initialModes, optionById, primaryFormatId, queue]);

  const count = selectionCount(selection);
  const continuity = useMemo(() => queueContinuity(queue, selection), [queue, selection]);
  const hasConfirmed = queue.length > 0 || matchedEntry !== null;
  const showOverview = view === 'overview' && hasConfirmed && !syncing;
  const modesFor = useCallback(
    (formatId: string): QueueMode[] => selection.byFormat[formatId]?.modes ?? [],
    [selection],
  );
  const rankedFormatIds = useMemo(
    () =>
      selection.formats.filter((formatId) =>
        (selection.byFormat[formatId]?.modes ?? []).includes('ranked'),
      ),
    [selection],
  );

  // Beta: a fila só busca quadra pública; privada/tanto faz abrem o popup.
  const courtFor = useCallback((formatId: string): QueueCourtPreference | undefined => {
    return betaCourtForSearch();
  }, []);

  // Um nível casual para todos os esportes; ranqueada não tem nível.
  const defaultLevelFor = useCallback(
    (formatId: string, mode: QueueMode): QueueLevel | null =>
      mode === 'casual' ? casualLevel : null,
    [casualLevel],
  );

  // Revisão: um par por linha; casual mostra nível, ranqueada mostra divisão.
  const reviewRows = useMemo(
    () =>
      selectionPairs(selection).map(({ formatId, mode }) => ({
        formatId,
        mode,
        level: mode === 'casual' ? defaultLevelFor(formatId, mode) : null,
        ranked: mode === 'ranked' ? rankedDetail(ratings[formatId]) : null,
        court: courtFor(formatId),
      })),
    [courtFor, defaultLevelFor, ratings, selection],
  );
  // Checklist explícito: o CTA só libera com todos os pré-requisitos locais.
  // A fila vence o perfil: esporte/nível/quadra escolhidos aqui bastam.
  const prerequisites = useMemo(
    () =>
      queuePrerequisites({
        selection,
        levelFor: defaultLevelFor,
        courtFor,
        regionRadiusKm: profile?.region?.radius_km ?? null,
        availabilityCount: localWindows.length,
      }),
    [courtFor, defaultLevelFor, localWindows.length, profile, selection],
  );
  const prerequisitesReady = prerequisites.length === 0;

  // Mantém o rascunho enquanto o formulário está visível. O servidor só é
  // alterado no `PUT` de confirmação (ou no editor de horários do Passo 3).
  useEffect(() => {
    if (showOverview || syncing) {
      return;
    }
    queueDraft = {
      selection,
      step: wizardStep,
      casualLevel,
      // Agenda vazia ainda não sincronizada com o perfil não vira rascunho:
      // ao voltar, o perfil carregado preenche o editor normalmente.
      ...(windowsTouched.current || localWindows.length > 0 ? { windows: localWindows } : {}),
    };
  }, [casualLevel, localWindows, selection, showOverview, syncing, wizardStep]);

  const ratingsRef = useRef(ratings);
  const requestedRatings = useRef(new Set<string>());

  useEffect(() => {
    ratingsRef.current = ratings;
  }, [ratings]);

  // Ranqueada exibe a divisão de cada esporte; buscamos o rating por formato.
  useEffect(() => {
    for (const formatId of rankedFormatIds) {
      if (ratingsRef.current[formatId] || requestedRatings.current.has(formatId)) {
        continue;
      }
      requestedRatings.current.add(formatId);
      loadRating(formatId).catch(() => {
        requestedRatings.current.delete(formatId);
      });
    }
  }, [loadRating, rankedFormatIds]);

  // A agenda local só adota o perfil enquanto o usuário não editou no wizard.
  useEffect(() => {
    if (windowsTouched.current) {
      return;
    }
    setLocalWindows(profile?.availability ?? []);
  }, [profile?.availability]);

  const markTouched = useCallback(() => {
    touched.current = true;
    setFailure(null);
  }, []);

  // Persiste a agenda local a cada edição. Falha mantém as janelas na tela e
  // acende um único aviso com "Tentar novamente"; a última edição vence.
  const persistWindows = useCallback(
    async (next: AvailabilityWindow[]): Promise<boolean> => {
      if (!session) {
        return false;
      }
      const request = availabilityRequest.current + 1;
      availabilityRequest.current = request;
      setAvailabilitySaving(true);
      setAvailabilityFailed(false);
      try {
        const updated = await api.profile.replaceAvailability(session.accessToken, next);
        if (request !== availabilityRequest.current) {
          return false;
        }
        applyProfile(updated);
        setAvailabilityDirty(false);
        return true;
      } catch (cause) {
        if (request === availabilityRequest.current) {
          setAvailabilityFailed(true);
          setAvailabilityDirty(true);
          if (__DEV__) {
            console.warn('PUT /me/availability falhou', describeApiError(cause));
          }
        }
        return false;
      } finally {
        if (request === availabilityRequest.current) {
          setAvailabilitySaving(false);
        }
      }
    },
    [applyProfile, session],
  );

  const changeWindows = useCallback(
    (next: AvailabilityWindow[]) => {
      windowsTouched.current = true;
      setAvailabilityDirty(true);
      setFailure(null);
      setLocalWindows(next);
      void persistWindows(next);
    },
    [persistWindows],
  );

  const changeRadius = useCallback(
    async (radiusKm: number) => {
      if (!session || radiusBusy) {
        return;
      }
      setRadiusBusy(true);
      setRadiusFailed(null);
      try {
        const updated = await api.profile.setRegionRadius(session.accessToken, radiusKm);
        applyProfile(updated);
      } catch (cause) {
        setRadiusFailed(radiusKm);
        if (__DEV__) {
          console.warn('PATCH /me/region/radius falhou', describeApiError(cause));
        }
      } finally {
        setRadiusBusy(false);
      }
    },
    [applyProfile, radiusBusy, session],
  );

  const toggleFormat = useCallback(
    (formatId: string) => {
      markTouched();
      setSelection((current) => {
        const next = withFormatToggled(current, formatId);
        // Ao marcar, o esporte já nasce com nível e quadra: o passo 2 vem
        // preenchido e o confirmar não esbarra em `sport_profile_required`.
        return withSportDefaults(next, formatId, casualLevel, betaCourtForSearch());
      });
    },
    [casualLevel, markTouched],
  );

  const chooseLevel = useCallback(
    (level: QueueLevel) => {
      markTouched();
      setCasualChoice(level);
    },
    [markTouched],
  );

  const toggleMode = useCallback(
    (formatId: string, mode: QueueMode) => {
      markTouched();
      setSelection((current) => withModeToggled(current, formatId, mode));
    },
    [markTouched],
  );

  const chooseCourt = useCallback(
    (formatId: string, value: QueueCourtPreference) => {
      if (betaCourtBlocked(value)) {
        return;
      }
      markTouched();
      setSelection((current) => withCourt(current, formatId, value));
    },
    [markTouched],
  );

  const startEdit = useCallback(() => {
    touched.current = true;
    setFailure(null);
    setView('edit');
    setWizardStep(1);
    if (queue.length > 0) {
      const fromQueue = selectionFromEntries(queue);
      setSelection(
        buildSelection(
          fromQueue.formats.filter((id) => optionById.has(id)),
          fromQueue.byFormat,
        ),
      );
    }
  }, [optionById, queue]);

  const backToOverview = useCallback(() => {
    setFailure(null);
    setView('overview');
    setNow(new Date());
  }, []);

  const reduceMotion = useReducedMotion();
  const [listOpacity] = useState(() => new Animated.Value(1));
  const confirmedSignature = useMemo(
    () => `${queue.map((entry) => entry.id).join('|')}|${matchedEntry?.id ?? ''}`,
    [matchedEntry?.id, queue],
  );
  const signatureRef = useRef(confirmedSignature);

  // A lista confirmada só muda depois do 2xx do PUT ou de um GET. Durante a
  // chamada ela permanece visível e esmaecida; ao confirmar, volta em 180 ms.
  useEffect(() => {
    const changed = signatureRef.current !== confirmedSignature;
    signatureRef.current = confirmedSignature;
    if (changed && !busy) {
      listOpacity.setValue(0.6);
    }
    const animation = Animated.timing(listOpacity, {
      toValue: busy ? 0.55 : 1,
      duration: motionDuration(duration.base, reduceMotion),
      easing: easing.standard,
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [busy, confirmedSignature, listOpacity, reduceMotion]);

  const submit = useCallback(async () => {
    if (busyRef.current) {
      return;
    }
    if (!session) {
      nav.toast('Entre na sua conta para buscar partida.');
      return;
    }
    const problem = selectionError(selection);
    if (problem) {
      setFailure({ code: 'invalid_selection', message: problem });
      return;
    }
    if (prerequisites.length > 0) {
      setFailure({ code: prerequisites[0].code, message: prerequisites[0].message });
      return;
    }
    // Um único payload explícito: casual leva nível; ranqueada omite a chave.
    // A quadra vai em cada item; o global legado não é enviado.
    const payload = buildSelectionPayload(selection, defaultLevelFor, courtFor);
    const payloadProblem = selectionItemsError(payload.selections);
    if (payloadProblem) {
      setFailure({ code: 'invalid_selection', message: payloadProblem });
      return;
    }
    busyRef.current = true;
    setBusy(true);
    setFailure(null);
    clearQueueNotice();
    try {
      // Se o editor do Passo 3 tem alteração ainda não confirmada no servidor,
      // ela precisa ir antes do PUT da fila para o matchmaking usar o horário
      // mostrado na tela.
      if (availabilityDirty) {
        const saved = await persistWindows(localWindows);
        if (!saved) {
          setFailure({
            code: 'availability_save_failed',
            message:
              'Não foi possível salvar seus horários. Suas janelas continuam aqui; tente novamente.',
          });
          return;
        }
      }
      // O nível da fila vem do perfil de cada formato (o servidor não aceita
      // override). Grava o nível casual único e a quadra pública nos formatos
      // selecionados antes do PUT da fila, senão o formato sem perfil é
      // recusado com `sport_profile_required`.
      // Perfil com formato que saiu do catálogo não pode ser reenviado (o
      // servidor recusaria o PUT inteiro); só o catálogo atual é enviado.
      const knownSports = (profile?.sports ?? []).filter(
        (sport) => catalogFormatIds.size === 0 || catalogFormatIds.has(sport.format_id),
      );
      let updated: Profile;
      try {
        updated = await api.profile.replaceSports(
          session.accessToken,
          mergeSelectedSports(knownSports, selection.formats, casualLevel, betaCourtForSearch()),
        );
      } catch (cause) {
        if (__DEV__) {
          console.warn('PUT /me/sports falhou', describeApiError(cause));
        }
        setFailure({
          code: cause instanceof ApiError ? cause.code : 'request_failed',
          message: 'Não foi possível salvar seu nível e quadra. Nada foi alterado; tente de novo.',
        });
        return;
      }
      applyProfile(updated);
      // Uma única chamada: o servidor substitui todas as entradas de uma vez.
      const result = await replaceQueue(payload);
      if (result.ok) {
        touched.current = false;
        queueDraft = null;
        AccessibilityInfo.announceForAccessibility(
          hasConfirmed ? 'Busca atualizada.' : 'Busca iniciada.',
        );
        if (nav.params.from === 'queue-search') {
          nav.back();
        } else {
          nav.replace('queue-search', {});
        }
        return;
      }
      if (__DEV__) {
        console.warn('PUT /matchmaking/queue falhou', result.code);
      }
      if (result.code === 'invalid_format') {
        // Catálogo velho: relê /sports aguardando a rede antes de devolver a
        // seleção ao usuário; nunca confirmamos de novo com o snapshot antigo.
        let refreshed = catalog;
        try {
          refreshed = await loadCatalog({ force: true, awaitRefresh: true });
        } catch (cause) {
          if (__DEV__) {
            console.warn('GET /sports após invalid_format falhou', describeApiError(cause));
          }
        }
        setSelection((current) => selectionAfterCatalogRefresh(current, refreshed));
        setWizardStep(1);
        const message = queueFailureMessage(result.code);
        setFailure({ code: result.code, message });
        AccessibilityInfo.announceForAccessibility(message);
        return;
      }
      setFailure({ code: result.code, message: queueFailureMessage(result.code) });
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, [
    catalog,
    catalogFormatIds,
    clearQueueNotice,
    casualLevel,
    courtFor,
    defaultLevelFor,
    hasConfirmed,
    loadCatalog,
    localWindows,
    availabilityDirty,
    persistWindows,
    nav,
    prerequisites,
    profile,
    applyProfile,
    replaceQueue,
    selection,
    session,
  ]);

  const oldestQueue = oldestCreatedAt(queue);
  const tick = useCallback(() => setNow(new Date()), []);
  useActiveInterval(tick, 1000, queue.length > 0);
  // Reancora quando a entrada mais antiga muda (GET/PUT) e garante que o
  // cronômetro não fique preso em 00:00 até o próximo tick.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setNow(new Date());
  }, [oldestQueue]);

  const overviewBack =
    hasConfirmed && !(nav.params.from === 'queue-search' && nav.canGoBack) ? backToOverview : null;

  // O header sempre oferece saída; sem pilha (reset/deep link), volta ao início.
  const leaveQueue = () => {
    if (nav.canGoBack) {
      nav.back();
      return;
    }
    nav.reset('home');
  };
  const announceStep = (step: QueueWizardStep) => {
    AccessibilityInfo.announceForAccessibility(`Passo ${step} de 4: ${QUEUE_WIZARD_TITLES[step]}`);
  };
  const wizardBack = () => {
    if (wizardStep > 1) {
      const step = previousWizardStep(wizardStep);
      setWizardStep(step);
      announceStep(step);
      return;
    }
    // Com busca ativa, o primeiro voltar devolve ao resumo em vez de sair.
    if (overviewBack) {
      overviewBack();
      return;
    }
    leaveQueue();
  };
  const goToNextStep = () => {
    const step = nextWizardStep(wizardStep);
    setWizardStep(step);
    announceStep(step);
  };
  // Ação principal destrava quando a etapa tem o que precisa. Nível e quadra
  // já vêm preenchidos, então só modo/região/agenda podem faltar de verdade.
  const stepReady =
    wizardStep === 1
      ? selection.formats.length > 0
      : wizardStep === 2
        ? selectionError(selection) === null
        : true;
  const stepError = wizardStep === 2 ? selectionError(selection) : null;

  // Android: nas etapas 2–4, voltar recua uma etapa antes de sair da tela.
  useEffect(() => {
    if (showOverview || syncing || wizardStep <= 1) {
      return;
    }
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      const step = previousWizardStep(wizardStep);
      setWizardStep(step);
      AccessibilityInfo.announceForAccessibility(
        `Passo ${step} de 4: ${QUEUE_WIZARD_TITLES[step]}`,
      );
      return true;
    });
    return () => subscription.remove();
  }, [showOverview, syncing, wizardStep]);

  if (syncing) {
    return (
      <Page brandHeader onBack={leaveQueue}>
        <SkeletonSwap
          loading
          skeleton={<LoadingState label="Sincronizando suas buscas…" variant="list" />}
        >
          {null}
        </SkeletonSwap>
      </Page>
    );
  }

  if (showOverview) {
    return (
      <Page brandHeader title="Buscas ativas" onBack={leaveQueue}>
        {syncError ? (
          <View style={{ gap: 8 }}>
            <Notice tone="orange" icon="alert">
              Não foi possível reler suas buscas.
            </Notice>
            <TextBtn onPress={() => void reloadQueue()}>Tentar novamente</TextBtn>
          </View>
        ) : null}
        <Animated.View style={{ opacity: listOpacity }}>
          <TutorialAnchor id="queue-overview">
            <Card tone="blue">
              {queue.length > 0 ? (
                <CardHeader
                  variant="label"
                  icon={<PulseDot color={palette.limeDeep} size={7} active />}
                  title="Aguardando partida"
                  badge={<Badge>{queue.length}</Badge>}
                />
              ) : null}
              {queue.length > 0 ? (
                <View style={{ marginTop: 10, gap: 12 }}>
                  {queue.map((entry) => (
                    <ActiveEntryRow
                      key={entry.id}
                      entry={entry}
                      catalog={catalog}
                      now={now}
                      profileAvailability={profile?.availability ?? []}
                    />
                  ))}
                </View>
              ) : null}
              {matchedEntry ? (
                <View style={{ marginTop: queue.length > 0 ? 12 : 0, gap: 4 }}>
                  <Txt variant="label">Partida encontrada</Txt>
                  <Txt variant="lead" weight="800">
                    {formatName(catalog, matchedEntry.format_id)} ·{' '}
                    {modeLabel(entryMode(matchedEntry))}
                    {entryLevelDetail(matchedEntry)}
                  </Txt>
                  {matchedEntry.lobby ? (
                    <View style={{ marginTop: 6 }}>
                      <Btn
                        tone="primary"
                        onPress={() =>
                          nav.replace('lobby-found', {
                            lobbyId: matchedEntry.lobby!.id,
                            mode: matchedEntry.mode,
                          })
                        }
                      >
                        Ver partida
                      </Btn>
                    </View>
                  ) : (
                    <Txt variant="tiny">Preparando o lobby da partida…</Txt>
                  )}
                </View>
              ) : null}
            </Card>
          </TutorialAnchor>
        </Animated.View>
        {queueNotice ? (
          <View style={{ gap: 8 }}>
            <Notice tone="orange" icon="alert">
              {queueNotice}
            </Notice>
            <TextBtn muted onPress={clearQueueNotice}>
              Dispensar aviso
            </TextBtn>
          </View>
        ) : null}
        <TutorialAnchor id="queue-edit">
          <Btn tone="primary" icon="search" onPress={startEdit}>
            Editar busca
          </Btn>
        </TutorialAnchor>
        <TextBtn onPress={() => nav.go('queue-search')}>Acompanhar busca</TextBtn>
      </Page>
    );
  }

  const casualSelected = selection.formats.some((formatId) =>
    modesFor(formatId).includes('casual'),
  );

  // Rodapé fixo com a única ação principal da etapa; o confirmar só existe na 4.
  const primaryAction =
    wizardStep < 4 ? (
      <Btn tone="primary" onPress={goToNextStep} disabled={!stepReady}>
        Continuar
      </Btn>
    ) : (
      <Btn
        tone="primary"
        icon="search"
        onPress={submit}
        disabled={busy || !prerequisitesReady || count === 0}
      >
        {busy
          ? hasConfirmed
            ? 'Atualizando busca…'
            : 'Entrando…'
          : hasConfirmed
            ? 'Atualizar busca'
            : 'Confirmar busca'}
      </Btn>
    );

  return (
    <Page brandHeader onBack={wizardBack} footer={primaryAction}>
      <SkeletonSwap
        loading={false}
        skeleton={<LoadingState label="Sincronizando suas buscas…" variant="list" />}
      >
        {syncError ? (
          <View style={{ gap: 8 }}>
            <Notice tone="orange" icon="alert">
              Não foi possível reler suas buscas.
            </Notice>
            <TextBtn onPress={() => void reloadQueue()}>Tentar novamente</TextBtn>
          </View>
        ) : null}
        {queueNotice ? (
          <View style={{ gap: 8 }}>
            <Notice tone="orange" icon="alert">
              {queueNotice}
            </Notice>
            <TextBtn muted onPress={clearQueueNotice}>
              Dispensar aviso
            </TextBtn>
          </View>
        ) : null}
        {profileFailed && profile === null ? (
          <View style={{ gap: 8 }}>
            <Notice tone="orange" icon="alert">
              Não foi possível carregar seu perfil.
            </Notice>
            <TextBtn
              onPress={() => {
                setProfileFailed(false);
                setProfileTick((current) => current + 1);
              }}
            >
              Tentar de novo
            </TextBtn>
          </View>
        ) : null}
        {failure?.code === 'invalid_format' && wizardStep !== 4 ? (
          <Notice tone="orange" icon="alert">
            {failure.message}
          </Notice>
        ) : null}

        <Appear style={{ gap: 14 }}>
          <TutorialAnchor id="queue-steps">
            <View style={{ gap: 8 }}>
              <Row between>
                <Txt variant="label">{`Passo ${wizardStep} de 4`}</Txt>
                <Txt variant="tiny">{QUEUE_WIZARD_TITLES[wizardStep]}</Txt>
              </Row>
              <Progress value={wizardProgress(wizardStep)} />
            </View>
          </TutorialAnchor>

          {wizardStep === 1 ? (
            <TutorialAnchor id="queue-search-form">
              <Card>
                <CardHeader
                  title="Escolha os esportes"
                  badge={<Txt variant="tiny">{formats.length} no catálogo</Txt>}
                />
                <SkeletonSwap
                  loading={catalogBusy}
                  skeleton={<LoadingState label="Carregando esportes…" />}
                >
                  {formats.length === 0 ? (
                    <View style={{ gap: 8, marginTop: 8 }}>
                      <Txt variant="tiny">Catálogo indisponível. Tente novamente.</Txt>
                      <TextBtn onPress={() => void retryCatalog()}>Tentar novamente</TextBtn>
                    </View>
                  ) : (
                    <ChipRow style={{ marginTop: 8 }}>
                      {formats.map((format) => (
                        <Chip
                          key={format.id}
                          on={isFormatSelected(selection, format.id)}
                          accessibilityLabel={`${format.name}, ${isFormatSelected(selection, format.id) ? 'selecionado' : 'não selecionado'}`}
                          onPress={() => toggleFormat(format.id)}
                        >
                          {format.name}
                        </Chip>
                      ))}
                    </ChipRow>
                  )}
                </SkeletonSwap>
              </Card>
            </TutorialAnchor>
          ) : null}

          {wizardStep === 2 ? (
            <>
              <Notice tone="orange" icon="alert">
                {BETA_COURT_NOTICE}
              </Notice>
              <Txt variant="tiny">
                Pública só forma partida com quem também aceita pública ou tanto faz.
              </Txt>

              {casualSelected ? (
                <Card>
                  <CardHeader title="Nível no casual" badge={<Badge>para todos</Badge>} />
                  <Txt variant="tiny" style={{ marginTop: 6 }}>
                    Um nível para todos os esportes casuais. O pareamento usa seu MMR casual.
                  </Txt>
                  <ChipRow style={{ marginTop: 10 }}>
                    {QUEUE_LEVELS.map((option) => (
                      <Chip
                        key={option}
                        on={casualLevel === option}
                        accessibilityLabel={`Nível casual: ${levelLabel(option)}`}
                        onPress={() => chooseLevel(option)}
                      >
                        {levelLabel(option)}
                      </Chip>
                    ))}
                  </ChipRow>
                </Card>
              ) : null}

              {stepError ? (
                <Notice tone="orange" icon="alert">
                  {stepError}
                </Notice>
              ) : null}

              {selection.formats.map((formatId) => (
                <SportConfigCard
                  key={formatId}
                  formatId={formatId}
                  catalog={catalog}
                  modes={modesFor(formatId)}
                  court={courtFor(formatId)}
                  courtDisabled={false}
                  rating={ratings[formatId]}
                  kept={continuity.kept.filter((entry) => entry.format_id === formatId)}
                  removed={continuity.removed.filter((entry) => entry.format_id === formatId)}
                  onModeToggle={(mode) => toggleMode(formatId, mode)}
                  onCourtChange={(court) => chooseCourt(formatId, court)}
                />
              ))}
            </>
          ) : null}

          {wizardStep === 3 ? (
            <Card>
              <CardHeader title="Quando você quer jogar" badge={<Badge>para todos</Badge>} />
              <Txt variant="tiny" style={{ marginTop: 6 }}>
                O mesmo horário vale para todas as buscas.
              </Txt>
              <View style={{ marginTop: 12 }}>
                <AvailabilityEditor windows={localWindows} onChange={changeWindows} />
              </View>
              {availabilityFailed ? (
                <View style={{ gap: 8, marginTop: 12 }}>
                  <Notice tone="orange" icon="alert">
                    Não foi possível salvar seus horários. Eles continuam aqui; tente novamente.
                  </Notice>
                  <TextBtn
                    onPress={() => {
                      setAvailabilityDirty(true);
                      void persistWindows(localWindows);
                    }}
                    disabled={availabilitySaving}
                  >
                    Tentar novamente
                  </TextBtn>
                </View>
              ) : null}
            </Card>
          ) : null}

          {wizardStep === 4 ? (
            <>
              <Card>
                <CardHeader
                  title="Região"
                  badge={
                    <Badge>{profile?.region ? `${profile.region.radius_km} km` : 'definir'}</Badge>
                  }
                />
                {profile?.region ? (
                  <>
                    <Txt variant="lead" weight="800" style={{ marginTop: 8 }}>
                      {profile.region.city ?? 'Localização aproximada'}
                    </Txt>
                    <Txt variant="label" style={{ marginTop: 10 }}>
                      Raio de busca
                    </Txt>
                    <ChipRow style={{ marginTop: 8 }}>
                      {RADIUS_OPTIONS.map((km) => (
                        <Chip
                          key={km}
                          on={profile.region?.radius_km === km}
                          disabled={radiusBusy}
                          accessibilityLabel={`Raio de ${km} km`}
                          onPress={() => void changeRadius(km)}
                        >
                          {km} km
                        </Chip>
                      ))}
                    </ChipRow>
                    {radiusFailed !== null ? (
                      <View style={{ gap: 8, marginTop: 10 }}>
                        <Notice tone="orange" icon="alert">
                          Não foi possível alterar o raio. O raio atual foi mantido.
                        </Notice>
                        <TextBtn
                          onPress={() => void changeRadius(radiusFailed)}
                          disabled={radiusBusy}
                        >
                          Tentar novamente
                        </TextBtn>
                      </View>
                    ) : null}
                  </>
                ) : (
                  <Txt variant="tiny" style={{ marginTop: 6 }}>
                    Defina sua região para buscar partida.
                  </Txt>
                )}
                <TextBtn onPress={() => nav.go('region')}>
                  {profile?.region ? 'Trocar região' : 'Definir região'}
                </TextBtn>
              </Card>

              <Animated.View style={{ opacity: listOpacity }}>
                <Card tone="flat">
                  <CardHeader variant="label" title="Revisão" badge={<Badge>{count}</Badge>} />
                  {reviewRows.length === 0 ? (
                    <Txt variant="tiny" style={{ marginTop: 6 }}>
                      Escolha pelo menos um esporte e um modo para continuar.
                    </Txt>
                  ) : (
                    <View style={{ marginTop: 10, gap: 8 }}>
                      {reviewRows.map((row) => (
                        <Txt
                          key={`${row.formatId}:${row.mode}`}
                          variant="sub"
                          style={{ flexShrink: 1 }}
                        >
                          {formatName(catalog, row.formatId)} · {modeLabel(row.mode)} ·{' '}
                          {row.mode === 'ranked'
                            ? row.ranked
                            : row.level
                              ? levelLabel(row.level)
                              : 'Nível a definir'}{' '}
                          · {row.court ? courtLabel(row.court) : 'Quadra a definir'}
                        </Txt>
                      ))}
                    </View>
                  )}
                  <Txt variant="tiny" style={{ marginTop: 8 }}>
                    Quadra pública: grátis
                  </Txt>
                  {continuity.kept.length > 0 ? (
                    <Txt variant="tiny" style={{ marginTop: 8 }}>
                      {continuity.kept.length}{' '}
                      {continuity.kept.length === 1
                        ? 'busca já ativa continua'
                        : 'buscas já ativas continuam'}{' '}
                      com o mesmo tempo de espera.
                    </Txt>
                  ) : null}
                  {continuity.removed.length > 0 ? (
                    <Txt variant="tiny" style={{ marginTop: 4 }}>
                      {continuity.removed.length}{' '}
                      {continuity.removed.length === 1
                        ? 'busca ativa será cancelada'
                        : 'buscas ativas serão canceladas'}{' '}
                      ao confirmar.
                    </Txt>
                  ) : null}
                </Card>
              </Animated.View>

              {failure ? (
                <View style={{ gap: 8 }}>
                  <Notice tone="orange" icon="alert">
                    {failure.message}
                  </Notice>
                  {failure.code === 'region_required' ? (
                    <TextBtn onPress={() => nav.go('region')}>Definir região</TextBtn>
                  ) : failure.code === 'sport_profile_required' ||
                    failure.code === 'profile_sport_required' ? (
                    <TextBtn onPress={() => nav.go('sports')}>Completar modalidades</TextBtn>
                  ) : failure.code === 'availability_required' ||
                    failure.code === 'availability_save_failed' ? (
                    <TextBtn
                      onPress={() => {
                        setWizardStep(3);
                        announceStep(3);
                      }}
                    >
                      Editar horários
                    </TextBtn>
                  ) : failure.code === 'ranked_restricted' ||
                    failure.code === 'trust_required' ||
                    failure.code === 'ranked_not_eligible' ? (
                    <TextBtn
                      onPress={() => {
                        setSelection((current) => withoutRanked(current));
                        setFailure(null);
                      }}
                    >
                      Buscar só casual
                    </TextBtn>
                  ) : failure.code === 'network_unavailable' ||
                    failure.code === 'request_timeout' ? (
                    <TextBtn onPress={() => void reloadQueue()}>Reler fila</TextBtn>
                  ) : null}
                </View>
              ) : null}

              <QueuePrerequisiteList
                items={prerequisites}
                onAction={(action) => {
                  if (action === 'availability') {
                    setWizardStep(3);
                    announceStep(3);
                    return;
                  }
                  nav.go(action);
                }}
              />
            </>
          ) : null}
        </Appear>
      </SkeletonSwap>
    </Page>
  );
}

export function QueueSearch() {
  const nav = useNav();
  const { palette } = useTheme();
  const {
    queue,
    matchedEntry,
    loadQueue,
    replaceQueue,
    cancelQueue,
    session,
    profile,
    catalog,
    queueReconnecting,
    queueNotice,
    clearQueueNotice,
    cacheFailed,
  } = useApp();
  const [now, setNow] = useState(() => new Date());
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(() => queue.length === 0 && !matchedEntry);
  const announcedMatch = useRef<string | null>(null);
  useEntryPerf('queue', !syncing);

  const oldest = oldestCreatedAt(queue);
  const tick = useCallback(() => setNow(new Date()), []);
  useActiveInterval(tick, 1000, queue.length > 0);
  // Reancora o relógio quando a entrada mais antiga muda (entrou, saiu, ou o
  // GET trouxe `created_at` novo).
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setNow(new Date());
  }, [oldest]);

  useEffect(() => {
    if (!session) {
      return;
    }
    let active = true;
    loadQueue()
      .then(() => {
        if (active) {
          setError(null);
        }
      })
      .catch((cause) => {
        if (active) {
          const code = cause instanceof ApiError ? cause.code : 'network_unavailable';
          setError(queueFailureMessage(code));
          if (__DEV__) {
            console.warn('GET /matchmaking/queue falhou', describeApiError(cause));
          }
        }
      })
      .finally(() => {
        if (active) {
          setSyncing(false);
        }
      });
    return () => {
      active = false;
    };
  }, [session, loadQueue]);

  // "Partida encontrada" é um estado único com ação explícita "Ver partida";
  // não teleporta o jogador para a partida sem o toque dele.
  useEffect(() => {
    const id = matchedEntry?.id ?? null;
    if (!id || announcedMatch.current === id) {
      return;
    }
    announcedMatch.current = id;
    AccessibilityInfo.announceForAccessibility('Partida encontrada.');
  }, [matchedEntry?.id]);

  useEffect(() => {
    if (queue.length === 0) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setConfirming(false);
    }
  }, [queue.length]);

  const cancel = async () => {
    if (busy) {
      return;
    }
    setBusy(true);
    setError(null);
    const result = await cancelQueue();
    if (result.ok) {
      setBusy(false);
      AccessibilityInfo.announceForAccessibility('Buscas canceladas.');
      nav.reset('home');
      nav.toast('Buscas canceladas.');
      return;
    }
    if (__DEV__) {
      console.warn('DELETE /matchmaking/queue falhou', result.code);
    }
    setError(queueFailureMessage(result.code));
    setBusy(false);
  };

  const cancelEntry = async (entry: QueueEntry) => {
    if (busy) {
      return;
    }
    const remaining = queue.filter((item) => item.id !== entry.id);
    setBusy(true);
    setError(null);
    if (remaining.length === 0) {
      const result = await cancelQueue();
      if (result.ok) {
        setBusy(false);
        AccessibilityInfo.announceForAccessibility('Busca cancelada.');
        nav.toast('Busca cancelada.');
        return;
      }
      if (__DEV__) {
        console.warn('DELETE /matchmaking/queue falhou', result.code);
      }
      setError(queueFailureMessage(result.code));
      setBusy(false);
      return;
    }
    // PUT com as restantes: o servidor cancela só a entrada removida e
    // preserva id/created_at das que continuam, sem reiniciar a espera.
    const payload = payloadFromEntries(remaining);
    const result = await replaceQueue(payload);
    if (result.ok) {
      setBusy(false);
      AccessibilityInfo.announceForAccessibility('Busca cancelada.');
      nav.toast('Busca cancelada.');
      return;
    }
    if (__DEV__) {
      console.warn('PUT /matchmaking/queue (cancelar busca) falhou', result.code);
    }
    setError(queueFailureMessage(result.code));
    setBusy(false);
  };

  const reload = async () => {
    setError(null);
    try {
      await loadQueue({ force: true });
    } catch (cause) {
      const code = cause instanceof ApiError ? cause.code : 'network_unavailable';
      setError(queueFailureMessage(code));
    }
  };

  // Sem pilha (deep link/reset), o voltar do header ainda tira o jogador da
  // tela em vez de virar um botão morto.
  const leaveSearch = () => {
    if (nav.canGoBack) {
      nav.back();
      return;
    }
    nav.reset('home');
  };

  const profileAvailability = profile?.availability ?? [];

  if (queue.length === 0 && !matchedEntry) {
    if (syncing) {
      return (
        <Page brandHeader onBack={leaveSearch}>
          <AuthHead step="Fila de jogo" title="Buscas ativas" />
          <SkeletonSwap
            loading
            skeleton={<LoadingState label="Sincronizando suas buscas…" variant="list" />}
          >
            {null}
          </SkeletonSwap>
        </Page>
      );
    }
    return (
      <Page brandHeader onBack={leaveSearch}>
        <AuthHead step="Fila de jogo" title="Buscas ativas" />
        <SkeletonSwap
          loading={false}
          skeleton={<LoadingState label="Sincronizando suas buscas…" variant="list" />}
        >
          <EmptyState
            title="Nenhuma busca ativa"
            text="Monte uma nova seleção para procurar partida."
            actions={
              <Btn tone="primary" onPress={() => nav.go('queue', { from: 'queue-search' })}>
                Buscar partida
              </Btn>
            }
          />
          {error ? (
            <View style={{ gap: 8 }}>
              <Notice tone="orange" icon="alert">
                {error}
              </Notice>
              <TextBtn onPress={() => void reload()}>Reler fila</TextBtn>
            </View>
          ) : null}
          {queueNotice ? (
            <View style={{ gap: 8 }}>
              <Notice tone="orange" icon="alert">
                {queueNotice}
              </Notice>
              <TextBtn muted onPress={clearQueueNotice}>
                Dispensar aviso
              </TextBtn>
            </View>
          ) : null}
        </SkeletonSwap>
      </Page>
    );
  }

  return (
    <Page brandHeader onBack={leaveSearch}>
      <AuthHead step="Fila de jogo" title="Buscas ativas" />
      <SkeletonSwap
        loading={false}
        skeleton={<LoadingState label="Sincronizando suas buscas…" variant="list" />}
      >
        {matchedEntry ? (
          <Appear>
            <Card tone="blue">
              <CardHeader variant="label" title="Partida encontrada" />
              <Text
                numberOfLines={2}
                style={{ fontSize: 20, lineHeight: 24, fontWeight: '900', color: palette.ink }}
              >
                {formatName(catalog, matchedEntry.format_id)} · {modeLabel(entryMode(matchedEntry))}
                {entryLevelDetail(matchedEntry)}
              </Text>
              {matchedEntry.lobby ? (
                <View style={{ marginTop: 10 }}>
                  <Btn
                    tone="primary"
                    onPress={() =>
                      matchedEntry.lobby &&
                      nav.replace('lobby-found', {
                        lobbyId: matchedEntry.lobby.id,
                        mode: matchedEntry.mode,
                      })
                    }
                  >
                    Ver partida
                  </Btn>
                </View>
              ) : (
                <Txt variant="tiny" style={{ marginTop: 6 }}>
                  Preparando o lobby da partida…
                </Txt>
              )}
            </Card>
          </Appear>
        ) : null}
        {queue.length > 0 ? (
          <Appear>
            <Card>
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <PulseDot color={palette.limeDeep} size={7} active />
                  <Txt variant="label">Aguardando partida</Txt>
                </View>
                {queueReconnecting ? <Badge>reconectando</Badge> : <Badge>atualizado</Badge>}
              </View>
              <View style={{ marginTop: 10, gap: 14 }}>
                {queue.map((entry) => (
                  <ActiveEntryRow
                    key={entry.id}
                    entry={entry}
                    catalog={catalog}
                    now={now}
                    profileAvailability={profileAvailability}
                    onCancel={() => void cancelEntry(entry)}
                    cancelDisabled={busy}
                  />
                ))}
              </View>
              {profile?.region?.city ? (
                <Txt variant="tiny" style={{ marginTop: 10 }}>
                  {profile.region.city}
                </Txt>
              ) : null}
            </Card>
          </Appear>
        ) : null}
        <Notice icon="clock">
          Não prometemos um tempo de espera — pode fechar o aplicativo ou voltar.
        </Notice>
        {queueNotice ? (
          <View style={{ gap: 8 }}>
            <Notice tone="orange" icon="alert">
              {queueNotice}
            </Notice>
            <TextBtn muted onPress={clearQueueNotice}>
              Dispensar aviso
            </TextBtn>
          </View>
        ) : null}
        {error ? (
          <View style={{ gap: 8 }}>
            <Notice tone="orange" icon="alert">
              {error}
            </Notice>
            <TextBtn onPress={() => void reload()}>Reler fila</TextBtn>
          </View>
        ) : null}
        {cacheFailed.queue ? (
          <Notice tone="orange" icon="wifi-off">
            Mostrando a fila salva neste aparelho. Reconectando para atualizar o estado.
          </Notice>
        ) : null}
        <Btn tone="primary" onPress={() => nav.go('queue', { from: 'queue-search' })}>
          Alterar busca
        </Btn>
        {confirming ? (
          <View style={{ gap: 8 }}>
            <Txt variant="h3">
              Cancelar as {queue.length} {queue.length === 1 ? 'busca' : 'buscas'}?
            </Txt>
            <Txt variant="tiny">
              As buscas ainda aguardando serão canceladas. A partida encontrada não é cancelada
              aqui.
            </Txt>
            <BtnRow>
              <Btn tone="ghost" onPress={() => setConfirming(false)} disabled={busy}>
                Manter
              </Btn>
              <Btn tone="danger" onPress={cancel} disabled={busy}>
                {busy ? 'Cancelando…' : 'Cancelar todas'}
              </Btn>
            </BtnRow>
          </View>
        ) : queue.length > 0 ? (
          <TextBtn muted onPress={() => setConfirming(true)} disabled={busy}>
            Cancelar todas as buscas
          </TextBtn>
        ) : null}
      </SkeletonSwap>
    </Page>
  );
}
