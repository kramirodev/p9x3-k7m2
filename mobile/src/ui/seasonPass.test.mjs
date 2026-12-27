import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  SEASON_PASS_ACTIVE_LABEL,
  SEASON_PASS_FREE_TIER_LABEL,
  SEASON_PASS_OFFER_LABEL,
  SEASON_PASS_ONE_PAYMENT_COPY,
  SEASON_PASS_PENDING_LABEL,
  SEASON_PASS_SAFETY_COPY,
  SEASON_PASS_UNAVAILABLE_COPY,
  entitlementDetail,
  seasonPassAvailability,
  seasonPassCoversQueueLobby,
  seasonPassEntryLabel,
  seasonPassEntryTone,
  seasonPassPurchaseErrorCopy,
  seasonPassSourceLabel,
  seasonPassStatusLabel,
  visiblePassBenefits,
} from './seasonPass.ts';

const state = {
  active: false,
  source: null,
  status: 'INACTIVE',
  expires_at: null,
  season_pass_id: null,
  benefits: ['season_track'],
  purchase_available: true,
  offer: {
    product_code: 'passe_elite',
    label: 'Passe de Elite',
    months: 3,
    tickets_included: 6,
    pix_cents: 4250,
    card_1x_cents: 4497,
    card_3x_cents: 4699,
    card_3x_installments_cents: [1566, 1566, 1567],
  },
};

test('estado ativo vence a oferta e nunca infere a partir do preço', () => {
  assert.equal(seasonPassAvailability(null), 'unavailable');
  assert.equal(seasonPassAvailability(state), 'available');
  assert.equal(
    seasonPassAvailability({ ...state, active: true, source: 'subscription' }),
    'active',
  );
});

test('sem oferta ou com compra desligada o estado é indisponível agora', () => {
  assert.equal(seasonPassAvailability({ ...state, purchase_available: false }), 'unavailable');
  assert.equal(seasonPassAvailability({ ...state, offer: null }), 'unavailable');
  assert.equal(
    seasonPassAvailability({ ...state, purchase_available: false, offer: null }),
    'unavailable',
  );
});

test('origem distingue compra do Passe de Elite de assinatura', () => {
  assert.equal(seasonPassSourceLabel('season_pass'), 'compra');
  assert.equal(seasonPassSourceLabel('subscription'), 'assinatura');
  assert.equal(seasonPassSourceLabel(null), '—');
});

test('status não vaza código cru em inglês', () => {
  assert.equal(seasonPassStatusLabel(null), SEASON_PASS_FREE_TIER_LABEL);
  assert.equal(
    seasonPassStatusLabel({ ...state, status: 'INACTIVE' }),
    SEASON_PASS_FREE_TIER_LABEL,
  );
  assert.equal(seasonPassStatusLabel({ ...state, status: 'PENDING' }), SEASON_PASS_PENDING_LABEL);
  assert.equal(
    seasonPassStatusLabel({ ...state, active: true, status: 'ACTIVE' }),
    SEASON_PASS_ACTIVE_LABEL,
  );
  assert.equal(
    seasonPassStatusLabel({ ...state, status: 'SOMETHING_NEW' }),
    SEASON_PASS_FREE_TIER_LABEL,
  );
});

test('quem não tem passe lê tier gratuito, nunca indisponível', () => {
  assert.equal(SEASON_PASS_FREE_TIER_LABEL, 'TIER GRATUITO');
  assert.equal(seasonPassEntryLabel({}), 'TIER GRATUITO');
  assert.equal(seasonPassEntryLabel({ status: 'NONE' }), 'TIER GRATUITO');
  assert.equal(seasonPassEntryLabel({ active: true }), SEASON_PASS_ACTIVE_LABEL);
  assert.equal(seasonPassEntryLabel({ status: 'PAID' }), SEASON_PASS_ACTIVE_LABEL);
  assert.equal(seasonPassEntryLabel({ status: 'PENDING' }), SEASON_PASS_PENDING_LABEL);
  assert.equal(seasonPassEntryLabel({ status: 'EXPIRED' }), 'EXPIRADO');
  assert.equal(seasonPassEntryLabel({ available: true }), SEASON_PASS_OFFER_LABEL);
  assert.equal(seasonPassEntryLabel({ loading: true }), 'CARREGANDO');
  assert.equal(seasonPassEntryTone(SEASON_PASS_FREE_TIER_LABEL), 'default');
  assert.equal(seasonPassEntryTone(SEASON_PASS_OFFER_LABEL), 'blue');
  assert.equal(seasonPassEntryTone(SEASON_PASS_ACTIVE_LABEL), 'lime');
  assert.equal(seasonPassEntryTone(SEASON_PASS_PENDING_LABEL), 'orange');
  // Estados reais vencem a oferta: não anunciar compra com pagamento em curso
  // nem chamar um passe expirado de tier gratuito.
  assert.equal(
    seasonPassEntryLabel({ status: 'PENDING', available: true }),
    SEASON_PASS_PENDING_LABEL,
  );
  assert.equal(seasonPassEntryLabel({ status: 'EXPIRED', available: true }), 'EXPIRADO');
});

test('erro de compra desligada vira indisponibilidade, não popup de dinheiro', () => {
  assert.equal(seasonPassPurchaseErrorCopy({ status: 403 }), SEASON_PASS_UNAVAILABLE_COPY);
  assert.equal(seasonPassPurchaseErrorCopy({ status: 404 }), SEASON_PASS_UNAVAILABLE_COPY);
  assert.equal(
    seasonPassPurchaseErrorCopy({ status: 409, code: 'season_pass_purchase_disabled' }),
    SEASON_PASS_UNAVAILABLE_COPY,
  );
  assert.match(
    seasonPassPurchaseErrorCopy({ status: 409, code: 'season_pass_already_active' }),
    /já tem o Passe de Elite/i,
  );
  assert.match(
    seasonPassPurchaseErrorCopy({ status: 400, code: 'terms_not_accepted' }),
    /Nenhuma cobrança foi feita/i,
  );
});

test('copy do passe é pagamento único pela temporada inteira, sem valor fixo', () => {
  assert.equal(SEASON_PASS_ONE_PAYMENT_COPY, 'Pagamento único pela temporada inteira.');
  assert.match(SEASON_PASS_ONE_PAYMENT_COPY, /temporada inteira/);
  assert.doesNotMatch(SEASON_PASS_ONE_PAYMENT_COPY, /R\$|\d+,\d{2}|assinatura|mensal/i);
  assert.equal(
    SEASON_PASS_SAFETY_COPY,
    'Pagamento único pela temporada; processado pelo parceiro.',
  );
});

test('cada benefício conhecido abre detalhe com o que libera e atalho válido', () => {
  const aliases = [
    'season_track',
    'pass_track',
    'track',
    'cosmetics',
    'cosmetic',
    'advanced_stats',
    'stats',
    'network',
    'profile_card',
    'private_lobby',
    'lobby',
    'cep_search',
    'cep',
  ];
  for (const code of aliases) {
    const detail = entitlementDetail(code);
    assert.ok(detail.title.length > 0, code);
    assert.ok(detail.summary.length > 12, code);
    assert.ok(detail.example, code);
    assert.ok(detail.action?.route, code);
    // Copy nunca inventa preço nem promete ingressos.
    assert.doesNotMatch(`${detail.summary} ${detail.example}`, /R\$|\d+,\d{2}|ingressos?/i, code);
  }
  assert.equal(entitlementDetail('season_track').action?.route, 'season-track');
  assert.equal(entitlementDetail('advanced_stats').action?.route, 'network');
  assert.equal(entitlementDetail('network').title, 'Rede');
  assert.match(entitlementDetail('advanced_stats').summary, /Rede/);
  assert.equal(entitlementDetail('profile_card').title, 'Cartão de perfil');
  assert.equal(entitlementDetail('profile_card').action?.route, 'profile-me');
  assert.equal(entitlementDetail('cep_search').action?.route, 'region-cep');
  assert.equal(entitlementDetail('private_lobby').action?.route, 'lobby-create');
  // Códigos legados de ingressos não aparecem na lista do Passe de Elite.
  assert.deepEqual(visiblePassBenefits(['season_track', 'tickets', 'free_tickets', 'cep_search']), [
    'season_track',
    'cep_search',
  ]);
});

test('código novo ganha detalhe mínimo, sem atalho e sem função inventada', () => {
  const detail = entitlementDetail('future_benefit');
  assert.equal(detail.title, 'Future benefit');
  assert.match(detail.summary, /Benefício confirmado pelo servidor/);
  assert.equal(detail.example, null);
  assert.equal(detail.action, null);
});

test('benefício Lobby privado descreve a regra real de chave', () => {
  const detail = entitlementDetail('private_lobby');
  assert.match(detail.summary, /Entrar direto/);
  assert.match(detail.summary, /Aprovar pedidos/);
  assert.match(detail.example, /Só convidados/);
  assert.match(detail.example, /grátis/);
  assert.equal(detail.action?.route, 'lobby-create');
});

test('tela do Passe e recibos não misturam rótulos, ingressos ou assinatura mensal', () => {
  const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
  const passScreen = read('../screens/seasonPass.tsx');
  const passUi = read('./seasonPass.ts');
  const catalog = read('../screens/catalog.tsx');
  assert.match(passScreen, /Válido até/);
  assert.match(passScreen, /origem:/);
  assert.match(passScreen, /Comprar o Passe de Elite/);
  assert.match(passScreen, /SEASON_PASS_SAFETY_COPY/);
  assert.doesNotMatch(
    passScreen,
    /label="Origem"|Vai até|ingressos inclusos|assinatura mensal|Abrir a trilha/,
  );
  assert.doesNotMatch(passUi, /TICKETS_BENEFIT|ingressos de recompensa/i);
  assert.doesNotMatch(catalog, /Ver comprovante|Ingressos usados|assinatura mensal/);
  assert.match(catalog, /Recibo interno, sem documento fiscal\./);
  assert.match(catalog, /Passe de Elite ativo até/);
  assert.match(catalog, /Ver meu Passe de Elite/);
  assert.match(catalog, /Já paguei/);
});

test('Passe de Elite cobre os modos de fila; assinatura não', () => {
  assert.equal(seasonPassCoversQueueLobby(null), false);
  assert.equal(seasonPassCoversQueueLobby({ ...state, active: false }), false);
  assert.equal(
    seasonPassCoversQueueLobby({ ...state, active: true, source: 'season_pass', benefits: [] }),
    true,
  );
  assert.equal(
    seasonPassCoversQueueLobby({
      ...state,
      active: true,
      source: 'subscription',
      benefits: ['tickets'],
    }),
    false,
  );
  assert.equal(
    seasonPassCoversQueueLobby({
      ...state,
      active: true,
      source: 'subscription',
      benefits: ['private_lobby'],
    }),
    true,
  );
});
