/**
 * Normalização e validação de SKUs no momento do cadastro.
 *
 * O SKU não é só uma etiqueta: viaja no caminho do URL (`PUT /products/:sku`,
 * `DELETE /products/:sku`), onde um `/` parte a rota e o pedido morre num 404
 * antes de tocar no produto. É também a chave de texto guardada em
 * `order_items.sku` e em `orders.returned_items`, usada para reencontrar a
 * variante ao repor stock numa troca — aí espaços ou caixa inconsistente fazem
 * o UPDATE não encontrar nada, sem erro visível.
 *
 * Daí o conjunto restrito: maiúsculas, dígitos, ponto, underscore e hífen.
 *
 * Só se aplica a SKUs novos. A importação por Excel apenas normaliza (sem
 * validar formato), para continuar a permitir corrigir SKUs antigos que já
 * tenham sido gravados fora destas regras.
 */

const SKU_MIN_LENGTH = 3;
const SKU_MAX_LENGTH = 64;
const SKU_ALLOWED_CHARS = /[^A-Z0-9._-]/g;
const SKU_PATTERN = /^[A-Z0-9][A-Z0-9._-]*$/;

const HINT = 'Usa apenas letras, dígitos, ponto, underscore ou hífen (ex.: JAQ-CAR-BOR-LXL).';

function badRequest(message) {
  const err = new Error(message);
  err.status = 400;
  return err;
}

/**
 * Devolve o SKU em maiúsculas e sem espaços nas pontas, ou lança um erro 400
 * com a razão concreta (para o formulário mostrar algo accionável).
 */
function normalizeSku(raw) {
  const sku = String(raw ?? '').trim().toUpperCase();

  if (!sku) throw badRequest('SKU é obrigatório.');

  const invalid = [...new Set(sku.match(SKU_ALLOWED_CHARS) || [])];
  if (invalid.length) {
    const list = invalid.map((c) => (c === ' ' ? 'espaço' : `«${c}»`)).join(', ');
    throw badRequest(`SKU inválido: não pode conter ${list}. ${HINT}`);
  }

  if (!SKU_PATTERN.test(sku)) {
    throw badRequest(`SKU inválido: tem de começar por letra ou dígito. ${HINT}`);
  }

  if (sku.length < SKU_MIN_LENGTH) {
    throw badRequest(`SKU demasiado curto (mínimo ${SKU_MIN_LENGTH} caracteres).`);
  }

  if (sku.length > SKU_MAX_LENGTH) {
    throw badRequest(`SKU demasiado longo (máximo ${SKU_MAX_LENGTH} caracteres).`);
  }

  return sku;
}

module.exports = {
  normalizeSku,
  SKU_MIN_LENGTH,
  SKU_MAX_LENGTH,
};
