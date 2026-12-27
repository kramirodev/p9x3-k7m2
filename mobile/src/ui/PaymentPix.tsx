import { useEffect, useState } from 'react';
import * as Clipboard from 'expo-clipboard';
import { Image, Linking, View } from 'react-native';

import type { BookingPayment, PurchasePayment } from '../api/types';
import { useNav, useTheme } from '../state/context';
import { cents } from './datetime';
import { Icon } from './icons';
import { Badge, Btn, Card, InlineNotice, Row, Txt } from './kit';
import { Text } from './text';

export function paymentState(
  ...statuses: (string | null | undefined)[]
): 'pending' | 'paid' | 'expired' | 'failed' {
  const values = statuses
    .filter((item): item is string => typeof item === 'string' && item.length > 0)
    .map((item) => item.toUpperCase());
  if (
    values.some((value) => ['PAID', 'PROCESSED', 'APPROVED', 'ACTIVE', 'CONFIRMED'].includes(value))
  ) {
    return 'paid';
  }
  if (values.some((value) => ['EXPIRED', 'CANCELLED', 'CANCELED'].includes(value))) {
    return 'expired';
  }
  if (values.some((value) => ['FAILED', 'REJECTED', 'REFUNDED'].includes(value))) {
    return 'failed';
  }
  return 'pending';
}

export function paymentStateLabel(state: 'pending' | 'paid' | 'expired' | 'failed'): string {
  if (state === 'paid') return 'PAGO';
  if (state === 'expired') return 'EXPIRADO';
  if (state === 'failed') return 'NÃO CONCLUÍDO';
  return 'AGUARDANDO PAGAMENTO';
}

function usePaymentCountdown(expiresAt: string | null) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  if (!expiresAt) {
    return null;
  }
  const remaining = new Date(expiresAt).getTime() - now;
  const safe = Math.max(0, remaining);
  const minutes = Math.floor(safe / 60000);
  const seconds = Math.floor((safe % 60000) / 1000);
  return {
    expired: remaining <= 0,
    label: `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`,
  };
}

export function PaymentPix({
  payment,
  purchaseStatus,
  amountCents,
  onRefresh,
  refreshing,
  copyPaste,
  qrImageBase64,
  qrImageUri,
  expiresAt,
  refreshLabel = 'Atualizar status',
}: {
  payment: PurchasePayment | BookingPayment | null;
  purchaseStatus?: string | null;
  amountCents?: number | null;
  onRefresh: () => void;
  refreshing?: boolean;
  /** Catálogo v2: o código e a imagem podem chegar fora do formato legado. */
  copyPaste?: string | null;
  qrImageBase64?: string | null;
  qrImageUri?: string | null;
  expiresAt?: string | null;
  /** Rótulo do botão de conferir pagamento (ex.: "Já paguei" no Passe). */
  refreshLabel?: string;
}) {
  const nav = useNav();
  const { palette } = useTheme();
  const countdown = usePaymentCountdown(expiresAt ?? payment?.expires_at ?? null);
  const state = paymentState(purchaseStatus, payment?.provider_status);
  const qrCode = copyPaste ?? payment?.qr_code ?? null;
  const qrImage = qrImageBase64 ?? payment?.qr_code_base64 ?? null;

  const copy = async () => {
    if (!qrCode) {
      nav.toast('Código Pix indisponível.');
      return;
    }
    await Clipboard.setStringAsync(qrCode);
    nav.toast('Código Pix copiado.');
  };

  return (
    <Card style={{ alignItems: 'center' }}>
      {qrImage && qrImage.length > 100 ? (
        <Image
          source={{
            uri: `data:${qrImage.trim().startsWith('/9j/') ? 'image/jpeg' : 'image/png'};base64,${qrImage}`,
          }}
          style={{ width: 188, height: 188 }}
          resizeMode="contain"
        />
      ) : qrImageUri ? (
        <Image
          source={{ uri: qrImageUri }}
          style={{ width: 188, height: 188 }}
          resizeMode="contain"
        />
      ) : (
        <InlineNotice tone="orange" icon="alert" style={{ alignSelf: 'stretch' }}>
          O QR ainda não está disponível. Atualize o status ou tente novamente em instantes.
        </InlineNotice>
      )}
      {qrCode ? (
        <View style={{ width: '100%', marginTop: 10 }}>
          <Btn tone="ghost" icon="copy" onPress={copy}>
            Copiar código Pix
          </Btn>
        </View>
      ) : null}
      {payment?.ticket_url ? (
        <View style={{ width: '100%', marginTop: 8 }}>
          <Btn tone="ghost" icon="wallet" onPress={() => Linking.openURL(payment.ticket_url!)}>
            Abrir comprovante do Mercado Pago
          </Btn>
        </View>
      ) : null}
      <Row between style={{ width: '100%', marginTop: 12 }}>
        <Badge tone={state === 'paid' ? 'green' : state === 'pending' ? 'orange' : 'red'}>
          {paymentStateLabel(state)}
        </Badge>
        {amountCents != null ? <Txt variant="num">{cents(amountCents)}</Txt> : null}
      </Row>
      {payment?.status_detail ? (
        <Txt variant="tiny" style={{ marginTop: 8 }}>
          {payment.status_detail}
        </Txt>
      ) : null}
      {payment?.external_reference ? (
        <Txt variant="tiny" style={{ marginTop: 4 }}>
          Pedido: {payment.external_reference}
        </Txt>
      ) : null}
      {countdown ? (
        <View
          style={{
            width: '100%',
            marginTop: 12,
            paddingTop: 10,
            borderTopWidth: 1,
            borderTopColor: palette.line,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
          }}
        >
          <View style={{ flex: 1 }}>
            <Text
              style={{
                fontSize: 10.5,
                lineHeight: 13,
                fontWeight: '800',
                letterSpacing: 1,
                textTransform: 'uppercase',
                color: palette.muted,
              }}
            >
              Expiração do Pix
            </Text>
            <Text
              style={{
                fontSize: 18,
                lineHeight: 20,
                fontWeight: '900',
                fontVariant: ['tabular-nums'],
                color: countdown.expired ? palette.danger : palette.ink,
              }}
            >
              {countdown.expired ? 'expirado' : countdown.label}
            </Text>
            <Text style={{ fontSize: 11, lineHeight: 15, color: palette.muted, marginTop: 2 }}>
              {countdown.expired ? 'gere uma nova cobrança' : 'pagamento pendente'}
            </Text>
          </View>
          <Icon name="clock" size={16} color={palette.muted} />
        </View>
      ) : null}
      <View style={{ width: '100%', marginTop: 10 }}>
        <Btn tone="primary" onPress={onRefresh} disabled={refreshing || state !== 'pending'}>
          {refreshing ? 'Verificando…' : refreshLabel}
        </Btn>
      </View>
    </Card>
  );
}
