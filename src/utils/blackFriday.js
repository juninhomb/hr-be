/**
 * Campanha Black Friday no site público.
 * Liga com BLACK_FRIDAY=true no .env do backend (reiniciar o processo).
 *
 * - 15% sobre o preço de tabela, arredondado ao cêntimo por unidade.
 * - Portes grátis só em Portugal continental, quando os artigos já com 15%
 *   chegam a 120 €. Ilhas e destinos combinados no WhatsApp não mudam.
 * - Cupões do site ficam suspensos enquanto a campanha está activa.
 * Pedidos criados no admin não passam por aqui.
 */

const PERCENT = 15;
const FREE_SHIPPING_MIN_EUR = 120;
const COUPON_CODE = 'BLACKFRIDAY';

function isBlackFriday() {
  const raw = String(process.env.BLACK_FRIDAY ?? '').trim().toLowerCase();
  return raw === 'true' || raw === '1' || raw === 'yes';
}

function saleUnitCents(unitCents) {
  const cents = Math.round(Number(unitCents) || 0);
  if (!isBlackFriday() || cents <= 0) return cents;
  const off = Math.round((cents * PERCENT) / 100);
  return cents - off;
}

/**
 * @param {{ basePrice: number, qty: number }[]} entries
 */
function summarizePricedLines(entries) {
  let catalogCents = 0;
  let saleCents = 0;
  for (const entry of entries) {
    const qty = Math.round(Number(entry.qty) || 0);
    if (qty <= 0) continue;
    const unitCents = Math.round(Number(entry.basePrice) * 100);
    catalogCents += unitCents * qty;
    saleCents += saleUnitCents(unitCents) * qty;
  }
  const active = isBlackFriday();
  const payableCents = active ? saleCents : catalogCents;
  return {
    catalogEur: catalogCents / 100,
    payableEur: payableCents / 100,
    discountEur: active ? (catalogCents - saleCents) / 100 : 0,
    /** Subtotal que decide `free_above_eur` e o limiar da campanha. */
    shippingSubtotalEur: payableCents / 100,
  };
}

function isPortugalContinentalZone(country, zone) {
  if (String(country || '').trim().toUpperCase() !== 'PT') return false;
  if (!zone) return false;
  const prefix = String(zone.postal_code_prefix || '').trim();
  if (prefix.startsWith('9')) return false;
  const blob = `${zone.region || ''} ${zone.label || ''}`;
  if (/madeira|a[cç]ores/i.test(blob)) return false;
  return true;
}

/**
 * Mantém a quote da zona e, na campanha, zera o porte de Portugal continental
 * quando o valor dos artigos (já com 15%) chega a 120 €.
 */
function applyBlackFridayShipping(quote, { country, payableEur }) {
  if (!quote) return quote;
  if (!isBlackFriday() || !quote.zone) return quote;
  if (!isPortugalContinentalZone(country, quote.zone)) return quote;
  if (Number(payableEur) + 1e-9 < FREE_SHIPPING_MIN_EUR) return quote;
  return { ...quote, fee: 0, free_shipping_applied: true };
}

function discountLabel(couponCode) {
  if (String(couponCode || '').trim().toUpperCase() === COUPON_CODE) {
    return 'Black Friday −15%';
  }
  return null;
}

module.exports = {
  PERCENT,
  FREE_SHIPPING_MIN_EUR,
  COUPON_CODE,
  isBlackFriday,
  saleUnitCents,
  summarizePricedLines,
  isPortugalContinentalZone,
  applyBlackFridayShipping,
  discountLabel,
};
