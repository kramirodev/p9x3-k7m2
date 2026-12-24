import { useRef, useState } from 'react';
import { View, type TextInputInstance } from 'react-native';

import { useTheme } from '../state/context';
import {
  AVAILABILITY_TIME_ZONE,
  formatWeekdayList,
  planAddWindow,
  toggleWeekday,
  type AvailabilityWindow,
} from './availability';
import { BottomSheetFrame, useSheetClose } from './BottomSheetFrame';
import { Btn, BtnRow, Chip, ChipRow, Txt } from './kit';
import { WEEKDAY_NAMES } from './datetime';
import { Text } from './text';
import { TimeField, formatTimeRange } from './TimeField';

const TIME_ZONE = AVAILABILITY_TIME_ZONE;

export function AddWindowSheet({
  visible,
  initialWeekday,
  existing = [],
  onClose,
  onAdd,
}: {
  visible: boolean;
  initialWeekday: number;
  /** Janelas já na disponibilidade: bloqueiam sobreposição antes de adicionar. */
  existing?: AvailabilityWindow[];
  onClose: () => void;
  /** Recebe uma janela por dia marcado (a mesma faixa expandida). */
  onAdd: (windows: AvailabilityWindow[]) => void;
}) {
  return (
    <AddWindowForm
      visible={visible}
      initialWeekday={initialWeekday}
      existing={existing}
      onClose={onClose}
      onAdd={onAdd}
    />
  );
}

/** Botões ficam no footer do frame: sempre acima do teclado e da barra do sistema. */
function AddWindowFooter({ error, onSubmit }: { error: string | null; onSubmit: () => boolean }) {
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
          Adicionar
        </Btn>
      </BtnRow>
    </View>
  );
}

function AddWindowForm({
  visible,
  initialWeekday,
  existing,
  onClose,
  onAdd,
}: {
  visible: boolean;
  initialWeekday: number;
  existing: AvailabilityWindow[];
  onClose: () => void;
  onAdd: (windows: AvailabilityWindow[]) => void;
}) {
  const { palette } = useTheme();
  const endRef = useRef<TextInputInstance>(null);
  const [days, setDays] = useState<number[]>([initialWeekday]);
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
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
    const plan = planAddWindow(existing, { days, start, end }, { timezone: TIME_ZONE });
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
      title="Adicionar horário"
      subtitle="Marque um ou mais dias e informe a mesma janela de início e fim para eles."
      accessibilityLabel="Adicionar horário de disponibilidade"
      footer={<AddWindowFooter error={error} onSubmit={submit} />}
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
        <Txt variant="tiny">
          Fuso {TIME_ZONE}. O horário vale só na sua disponibilidade; a partida ainda depende de
          lobby compatível.
        </Txt>
      </View>
    </BottomSheetFrame>
  );
}
