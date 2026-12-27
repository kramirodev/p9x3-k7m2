import { useRef, useState } from 'react';
import { View, type TextInputInstance } from 'react-native';

import { useTheme } from '../state/context';
import {
  AVAILABILITY_COPY,
  AVAILABILITY_TIME_ZONE,
  clockInput,
  formatWeekdayList,
  planAddWindow,
  planReplaceWindows,
  toggleWeekday,
  type AvailabilityWindow,
} from './availability';
import { BottomSheetFrame, useSheetClose } from './BottomSheetFrame';
import { Btn, BtnRow, Chip, ChipRow, Txt } from './kit';
import { WEEKDAY_NAMES } from './datetime';
import { Text } from './text';
import { TimeField, formatTimeRange } from './TimeField';

const TIME_ZONE = AVAILABILITY_TIME_ZONE;

function normalizeInitialDays(days: number[] | undefined, fallback: number): number[] {
  const picked = (days ?? []).filter((day) => Number.isInteger(day) && day >= 1 && day <= 7);
  if (picked.length === 0) {
    return [fallback];
  }
  return [...new Set(picked)].sort((a, b) => a - b);
}

export function AddWindowSheet({
  visible,
  initialWeekday = 1,
  initialDays,
  initialStart,
  initialEnd,
  replaceIndices,
  existing = [],
  title = 'Adicionar horário',
  subtitle = 'Marque um ou mais dias e informe a mesma janela de início e fim para eles.',
  confirmLabel = 'Adicionar',
  onClose,
  onAdd,
}: {
  visible: boolean;
  initialWeekday?: number;
  /** Dias já marcados (edição/aplicar); vazio usa `initialWeekday`. */
  initialDays?: number[];
  initialStart?: string;
  initialEnd?: string;
  /** Índices das janelas existentes que serão substituídas (editar/aplicar). */
  replaceIndices?: number[];
  /** Janelas já na disponibilidade: bloqueiam sobreposição antes de confirmar. */
  existing?: AvailabilityWindow[];
  title?: string;
  subtitle?: string;
  confirmLabel?: string;
  onClose: () => void;
  /** Recebe a lista completa resultante (janelas mantidas + novas). */
  onAdd: (windows: AvailabilityWindow[]) => void;
}) {
  return (
    <AddWindowForm
      visible={visible}
      initialWeekday={initialWeekday}
      initialDays={initialDays}
      initialStart={initialStart}
      initialEnd={initialEnd}
      replaceIndices={replaceIndices}
      existing={existing}
      title={title}
      subtitle={subtitle}
      confirmLabel={confirmLabel}
      onClose={onClose}
      onAdd={onAdd}
    />
  );
}

/** Botões ficam no footer do frame: sempre acima do teclado e da barra do sistema. */
function AddWindowFooter({
  error,
  confirmLabel,
  onSubmit,
}: {
  error: string | null;
  confirmLabel: string;
  onSubmit: () => boolean;
}) {
  const { palette, dark } = useTheme();
  const close = useSheetClose();
  return (
    <View style={{ gap: 10 }}>
      {error ? (
        <Text
          accessibilityLiveRegion="polite"
          style={{ fontSize: 13, lineHeight: 18, color: dark ? palette.danger : palette.lime }}
        >
          {error}
        </Text>
      ) : null}
      <BtnRow>
        <Btn tone="ghost" onPress={() => close()}>
          Cancelar
        </Btn>
        <Btn
          tone="primary"
          onPress={() => {
            if (onSubmit()) {
              close();
            }
          }}
        >
          {confirmLabel}
        </Btn>
      </BtnRow>
    </View>
  );
}

function AddWindowForm({
  visible,
  initialWeekday,
  initialDays,
  initialStart,
  initialEnd,
  replaceIndices,
  existing,
  title,
  subtitle,
  confirmLabel,
  onClose,
  onAdd,
}: {
  visible: boolean;
  initialWeekday: number;
  initialDays?: number[];
  initialStart?: string;
  initialEnd?: string;
  replaceIndices?: number[];
  existing: AvailabilityWindow[];
  title: string;
  subtitle: string;
  confirmLabel: string;
  onClose: () => void;
  onAdd: (windows: AvailabilityWindow[]) => void;
}) {
  const { palette } = useTheme();
  const endRef = useRef<TextInputInstance>(null);
  const [days, setDays] = useState<number[]>(() =>
    normalizeInitialDays(initialDays, initialWeekday),
  );
  const [start, setStart] = useState(() => (initialStart ? clockInput(initialStart) : ''));
  const [end, setEnd] = useState(() => (initialEnd ? clockInput(initialEnd) : ''));
  const [error, setError] = useState<string | null>(null);

  const preview = formatTimeRange(start, end);
  const selectedDays = formatWeekdayList(days);

  const changeStart = (next: string) => {
    setError(null);
    setStart(next);
  };
  const changeEnd = (next: string) => {
    setError(null);
    setEnd(next);
  };
  const toggle = (weekday: number) => {
    setError(null);
    setDays((current) => toggleWeekday(current, weekday));
  };

  const submit = () => {
    const draft = { days, start, end };
    const plan =
      replaceIndices && replaceIndices.length > 0
        ? planReplaceWindows(existing, replaceIndices, draft, { timezone: TIME_ZONE })
        : planAddWindow(existing, draft, { timezone: TIME_ZONE });
    if (!plan.ok) {
      setError(plan.error);
      return false;
    }
    setError(null);
    onAdd(plan.windows);
    return true;
  };

  return (
    <BottomSheetFrame
      visible={visible}
      onClose={onClose}
      title={title}
      subtitle={subtitle}
      accessibilityLabel={title}
      footer={<AddWindowFooter error={error} confirmLabel={confirmLabel} onSubmit={submit} />}
    >
      <View style={{ gap: 14 }}>
        <View style={{ gap: 8 }}>
          <ChipRow>
            {WEEKDAY_NAMES.map((day, index) => {
              const weekday = index + 1;
              return (
                <Chip
                  key={day}
                  on={days.includes(weekday)}
                  onPress={() => toggle(weekday)}
                  accessibilityLabel={day}
                >
                  {day}
                </Chip>
              );
            })}
          </ChipRow>
          <Txt variant="tiny">
            {selectedDays ? `Dias marcados: ${selectedDays}.` : 'Marque pelo menos um dia.'}
          </Txt>
        </View>
        <View style={{ flexDirection: 'row', gap: 10, flexWrap: 'wrap' }}>
          <View style={{ flexGrow: 1, flexBasis: 130, minWidth: 0 }}>
            <TimeField
              label="Início"
              value={start}
              onChange={changeStart}
              autoFocus
              returnKeyType="next"
              onSubmitEditing={() => endRef.current?.focus()}
              accessibilityLabel="Horário de início"
            />
          </View>
          <View style={{ flexGrow: 1, flexBasis: 130, minWidth: 0 }}>
            <TimeField
              label="Fim"
              value={end}
              onChange={changeEnd}
              inputRef={endRef}
              returnKeyType="done"
              accessibilityLabel="Horário de fim"
            />
          </View>
        </View>
        {preview ? (
          <Text
            accessibilityLiveRegion="polite"
            style={{ fontSize: 13, lineHeight: 18, fontWeight: '700', color: palette.ink }}
          >
            Janela: {preview}
            {selectedDays ? ` · ${selectedDays}` : ''}
          </Text>
        ) : null}
        <Txt variant="tiny">{AVAILABILITY_COPY.timezone}.</Txt>
      </View>
    </BottomSheetFrame>
  );
}
