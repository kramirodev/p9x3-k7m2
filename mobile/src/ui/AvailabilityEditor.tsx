import { useState } from 'react';
import { View } from 'react-native';

import { useTheme } from '../state/context';
import { AddWindowSheet } from './AddWindowSheet';
import {
  formatAvailabilityGroup,
  groupAvailabilityWindows,
  removeWindowsAt,
  type AvailabilityGroup,
  type AvailabilityWindow,
} from './availability';
import { Btn, TextBtn } from './kit';
import { Text } from './text';

type EditorSheet = { kind: 'add' } | { kind: 'edit' | 'apply'; group: AvailabilityGroup } | null;

/**
 * Editor inline da disponibilidade semanal, reutilizado pela tela
 * Disponibilidade e pelo Passo 3 do wizard da fila. Agrupa dias com a mesma
 * faixa em uma linha ("19:00-21:00 · Seg, Ter, Qua, Qui") e permite editar,
 * remover ou aplicar a outros dias sem redigitar o restante.
 */
export function AvailabilityEditor({
  windows,
  onChange,
  disabled = false,
  emptyText = 'Nenhum horário cadastrado. Adicione quando você costuma jogar.',
}: {
  windows: AvailabilityWindow[];
  onChange: (windows: AvailabilityWindow[]) => void;
  disabled?: boolean;
  emptyText?: string;
}) {
  const { palette } = useTheme();
  const [sheet, setSheet] = useState<EditorSheet>(null);
  const groups = groupAvailabilityWindows(windows);

  const close = () => setSheet(null);

  const sheetProps = (() => {
    if (sheet?.kind === 'edit') {
      return {
        title: 'Editar horário',
        subtitle: 'Ajuste os dias e a faixa. Os demais horários continuam iguais.',
        confirmLabel: 'Salvar',
        initialDays: sheet.group.days,
        initialStart: sheet.group.start_time,
        initialEnd: sheet.group.end_time,
        replaceIndices: sheet.group.indices,
      };
    }
    if (sheet?.kind === 'apply') {
      return {
        title: 'Aplicar a outros dias',
        subtitle: 'Marque os dias que recebem esta mesma faixa.',
        confirmLabel: 'Aplicar',
        initialDays: sheet.group.days,
        initialStart: sheet.group.start_time,
        initialEnd: sheet.group.end_time,
        replaceIndices: sheet.group.indices,
      };
    }
    return {
      title: 'Adicionar horário',
      subtitle: 'Marque um ou mais dias e informe a mesma janela de início e fim para eles.',
      confirmLabel: 'Adicionar',
      initialDays: undefined,
      initialStart: undefined,
      initialEnd: undefined,
      replaceIndices: undefined,
    };
  })();

  return (
    <View style={{ gap: 12 }}>
      {groups.length === 0 ? (
        <Text style={{ fontSize: 13, lineHeight: 18, color: palette.muted }}>{emptyText}</Text>
      ) : (
        <View style={{ gap: 12 }}>
          {groups.map((group) => {
            const label = formatAvailabilityGroup(group);
            return (
              <View key={`${group.start_time}-${group.end_time}-${group.indices.join('-')}`}>
                <Text
                  style={{ fontSize: 15, lineHeight: 20, fontWeight: '800', color: palette.ink }}
                >
                  {label}
                </Text>
                <View
                  style={{
                    flexDirection: 'row',
                    flexWrap: 'wrap',
                    alignItems: 'center',
                    columnGap: 14,
                    marginTop: 2,
                  }}
                >
                  <TextBtn
                    dense
                    disabled={disabled}
                    accessibilityLabel={`Editar horário ${label}`}
                    onPress={() => setSheet({ kind: 'edit', group })}
                  >
                    Editar
                  </TextBtn>
                  <TextBtn
                    dense
                    disabled={disabled}
                    accessibilityLabel={`Aplicar horário ${label} a outros dias`}
                    onPress={() => setSheet({ kind: 'apply', group })}
                  >
                    Aplicar a outros dias
                  </TextBtn>
                  <TextBtn
                    dense
                    muted
                    disabled={disabled}
                    accessibilityLabel={`Remover horário ${label}`}
                    onPress={() => onChange(removeWindowsAt(windows, group.indices))}
                  >
                    Remover
                  </TextBtn>
                </View>
              </View>
            );
          })}
        </View>
      )}
      <Btn tone="soft" icon="plus" onPress={() => setSheet({ kind: 'add' })} disabled={disabled}>
        Adicionar horário
      </Btn>
      <AddWindowSheet
        key={
          sheet
            ? `${sheet.kind}-${sheet.kind === 'add' ? 'new' : sheet.group.indices.join(',')}`
            : 'closed'
        }
        visible={sheet !== null}
        initialWeekday={1}
        initialDays={sheetProps.initialDays}
        initialStart={sheetProps.initialStart}
        initialEnd={sheetProps.initialEnd}
        replaceIndices={sheetProps.replaceIndices}
        existing={windows}
        title={sheetProps.title}
        subtitle={sheetProps.subtitle}
        confirmLabel={sheetProps.confirmLabel}
        onClose={close}
        onAdd={(next) => {
          onChange(next);
          close();
        }}
      />
    </View>
  );
}
