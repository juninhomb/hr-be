const db = require('../config/db');

/**
 * Zona "Financeiro" do Dashboard (GET /api/orders/dashboard/finance).
 *
 * Regras (ver hr-fe/docs/superpowers/specs/2026-12-03-dashboard-financeiro-design.md):
 * - Receita: estados pago/expedido/enviado/entregue (igual a Vendas e Clientes).
 * - Trocas (origin = 'troca'): entram na receita e em `breakdown.exchanges`;
 *   ficam fora de pedidos, ticket médio, origem, pagamento, tops e clientes;
 *   contam como movimento no stock parado.
 * - Datas no fuso de Lisboa, independentemente do TimeZone da sessão.
 */

const PAID = `('pago','expedido','enviado','entregue')`;
const STALE_DAYS = 60;
const TOP_LIMIT = 5;
const STALE_LIMIT = 8;

const lisbonDate = (col) => `((${col}::timestamptz AT TIME ZONE 'Europe/Lisbon')::date)`;
const IS_TROCA = `(COALESCE(o.origin, '') = 'troca')`;
const IN_RANGE = `${lisbonDate('o.created_at')} BETWEEN $1::date AND $2::date`;
/** Variante de uma linha: pelo id e, só se faltar, pelo SKU (evita contar a dobrar). */
const ITEM_VARIANT_ID = `COALESCE(oi.variant_id, (SELECT pv.id FROM product_variants pv WHERE pv.sku = oi.sku LIMIT 1))`;

const MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;

const money = (v) => Math.round(Number(v || 0) * 100) / 100;
const pad = (n) => String(n).padStart(2, '0');
const lastDay = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();

function badRequest(message) {
  const err = new Error(message);
  err.status = 400;
  return err;
}

/**
 * Intervalos (inclusivos, `AAAA-MM-DD`) do mês pedido e do período de comparação.
 * Mês atual: dia 1 → hoje, contra os mesmos dias do mês anterior (limitado ao seu último dia).
 * Mês passado: mês inteiro contra mês anterior inteiro.
 */
function computeRanges(month, today) {
  const [y, m] = month.split('-').map(Number);
  const [ty, tm, td] = today.split('-').map(Number);
  const isCurrent = y === ty && m === tm;
  const py = m === 1 ? y - 1 : y;
  const pm = m === 1 ? 12 : m - 1;
  const curTo = isCurrent ? td : lastDay(y, m);
  const prevTo = isCurrent ? Math.min(td, lastDay(py, pm)) : lastDay(py, pm);
  return {
    current: { from: `${y}-${pad(m)}-01`, to: `${y}-${pad(m)}-${pad(curTo)}` },
    previous: { from: `${py}-${pad(pm)}-01`, to: `${py}-${pad(pm)}-${pad(prevTo)}` },
  };
}

function monthsBetween(fromMonth, toMonth) {
  const out = [];
  let [y, m] = toMonth.split('-').map(Number);
  const [fy, fm] = fromMonth.split('-').map(Number);
  while (y > fy || (y === fy && m >= fm)) {
    out.push(`${y}-${pad(m)}`);
    m -= 1;
    if (m === 0) { m = 12; y -= 1; }
  }
  return out;
}

const SUMMARY_SQL = `
  SELECT
    COALESCE(SUM(o.total_amount), 0) AS revenue,
    COALESCE(SUM(o.total_amount) FILTER (WHERE NOT ${IS_TROCA}), 0) AS sales_revenue,
    COUNT(*) FILTER (WHERE NOT ${IS_TROCA})::int AS orders,
    COALESCE(SUM(o.total_amount - COALESCE(o.shipping_fee, 0) + COALESCE(o.discount_amount, 0))
             FILTER (WHERE NOT ${IS_TROCA}), 0) AS products,
    COALESCE(SUM(COALESCE(o.shipping_fee, 0)) FILTER (WHERE NOT ${IS_TROCA}), 0) AS shipping,
    COALESCE(SUM(COALESCE(o.discount_amount, 0)) FILTER (WHERE NOT ${IS_TROCA}), 0) AS discounts,
    COALESCE(SUM(o.total_amount) FILTER (WHERE ${IS_TROCA}), 0) AS exchanges,
    COUNT(*) FILTER (WHERE NOT ${IS_TROCA} AND COALESCE(o.discount_amount, 0) > 0)::int AS coupon_orders
  FROM orders o
  WHERE o.status IN ${PAID} AND ${IN_RANGE}`;

const groupedSql = (col, alias) => `
  SELECT NULLIF(LOWER(TRIM(o.${col})), '') AS ${alias},
         COUNT(*)::int AS orders,
         COALESCE(SUM(o.total_amount), 0) AS revenue
    FROM orders o
   WHERE o.status IN ${PAID} AND NOT ${IS_TROCA} AND ${IN_RANGE}
   GROUP BY 1
   ORDER BY revenue DESC, orders DESC`;

const CUSTOMERS_SQL = `
  WITH firsts AS (
    SELECT o.customer_id, MIN(${lisbonDate('o.created_at')}) AS first_day
      FROM orders o
     WHERE o.status IN ${PAID} AND NOT ${IS_TROCA} AND o.customer_id IS NOT NULL
     GROUP BY o.customer_id
  ), month_rev AS (
    SELECT o.customer_id, SUM(o.total_amount) AS revenue
      FROM orders o
     WHERE o.status IN ${PAID} AND NOT ${IS_TROCA} AND o.customer_id IS NOT NULL AND ${IN_RANGE}
     GROUP BY o.customer_id
  )
  SELECT (f.first_day >= $1::date) AS is_new,
         COUNT(*)::int AS count,
         COALESCE(SUM(mr.revenue), 0) AS revenue
    FROM month_rev mr
    JOIN firsts f ON f.customer_id = mr.customer_id
   GROUP BY 1`;

const DAILY_SQL = `
  WITH dias AS (
    SELECT generate_series($1::date, $2::date, INTERVAL '1 day')::date AS dia
  )
  SELECT d.dia::text AS day,
         COALESCE(SUM(o.total_amount), 0) AS revenue,
         COUNT(o.id) FILTER (WHERE NOT ${IS_TROCA})::int AS orders
    FROM dias d
    LEFT JOIN orders o
      ON ${lisbonDate('o.created_at')} = d.dia
     AND o.status IN ${PAID}
   GROUP BY d.dia
   ORDER BY d.dia`;

const TOP_PRODUCTS_SQL = `
  SELECT p.name,
         SUM(oi.quantity)::int AS qty_sold,
         COALESCE(SUM(oi.quantity * oi.unit_price), 0) AS revenue
    FROM order_items oi
    JOIN orders o ON o.id = oi.order_id
    LEFT JOIN product_variants v ON v.id = ${ITEM_VARIANT_ID}
    LEFT JOIN products p ON p.id = v.product_id
   WHERE o.status IN ${PAID} AND NOT ${IS_TROCA} AND ${IN_RANGE}
     AND p.name IS NOT NULL
   GROUP BY p.id, p.name
   ORDER BY qty_sold DESC, revenue DESC
   LIMIT ${TOP_LIMIT}`;

const TOP_CUSTOMERS_SQL = `
  SELECT c.id, c.full_name, c.whatsapp_number,
         COUNT(o.id)::int AS orders_count,
         COALESCE(SUM(o.total_amount), 0) AS total_spent
    FROM orders o
    JOIN customers c ON c.id = o.customer_id
   WHERE o.status IN ${PAID} AND NOT ${IS_TROCA} AND ${IN_RANGE}
   GROUP BY c.id, c.full_name, c.whatsapp_number
   ORDER BY total_spent DESC, orders_count DESC
   LIMIT ${TOP_LIMIT}`;

/** Não depende do mês escolhido: é sempre "a partir de hoje". Trocas contam como saída. */
const STALE_SQL = `
  WITH last_sale AS (
    SELECT ${ITEM_VARIANT_ID} AS variant_id, MAX(o.created_at) AS last_at
      FROM order_items oi
      JOIN orders o ON o.id = oi.order_id
     WHERE o.status IN ${PAID}
     GROUP BY 1
  )
  SELECT v.sku, p.name, v.color, v.size, v.stock_quantity,
         (v.stock_quantity * p.base_price) AS value,
         COALESCE(p.is_saldo, false) AS is_saldo,
         (${lisbonDate('ls.last_at')})::text AS last_sold_at
    FROM product_variants v
    JOIN products p ON p.id = v.product_id
    LEFT JOIN last_sale ls ON ls.variant_id = v.id
   WHERE COALESCE(v.is_active, true) AND COALESCE(p.is_active, true)
     AND v.stock_quantity > 0
     AND COALESCE(v.created_at, '-infinity'::timestamp) < now() - INTERVAL '${STALE_DAYS} days'
     AND (ls.last_at IS NULL OR ls.last_at < now() - INTERVAL '${STALE_DAYS} days')
   ORDER BY value DESC, v.sku`;

function summaryFrom(row, range) {
  const orders = Number(row.orders || 0);
  return {
    revenue: money(row.revenue),
    orders,
    avg_ticket: orders ? money(Number(row.sales_revenue) / orders) : 0,
    from: range.from,
    to: range.to,
  };
}

class FinanceService {
  async getFinance(month) {
    const { rows: [t] } = await db.query(
      `SELECT ((now() AT TIME ZONE 'Europe/Lisbon')::date)::text AS today`,
    );
    const today = t.today;
    const currentMonth = today.slice(0, 7);
    const m = month == null || month === '' ? currentMonth : String(month);
    if (!MONTH_RE.test(m)) throw badRequest('Mês inválido — usa o formato AAAA-MM.');
    if (m > currentMonth) throw badRequest('Esse mês ainda não começou.');

    const { current, previous } = computeRanges(m, today);
    const cur = [current.from, current.to];

    const [
      curRes, prevRes, payRes, originRes, custRes, dailyRes, topProdRes, topCustRes, staleRes, firstRes,
    ] = await Promise.all([
      db.query(SUMMARY_SQL, cur),
      db.query(SUMMARY_SQL, [previous.from, previous.to]),
      db.query(groupedSql('payment_method', 'method'), cur),
      db.query(groupedSql('origin', 'origin'), cur),
      db.query(CUSTOMERS_SQL, cur),
      db.query(DAILY_SQL, cur),
      db.query(TOP_PRODUCTS_SQL, cur),
      db.query(TOP_CUSTOMERS_SQL, cur),
      db.query(STALE_SQL),
      db.query(`SELECT to_char(MIN(${lisbonDate('created_at')}), 'YYYY-MM') AS first FROM orders`),
    ]);

    const c = curRes.rows[0];
    const custNew = custRes.rows.find((r) => r.is_new === true);
    const custRet = custRes.rows.find((r) => r.is_new === false);
    const firstMonth = firstRes.rows[0].first && firstRes.rows[0].first < currentMonth
      ? firstRes.rows[0].first
      : currentMonth;
    const staleItems = staleRes.rows.map((r) => ({
      sku: r.sku,
      name: r.name,
      color: r.color,
      size: r.size,
      stock_quantity: Number(r.stock_quantity),
      value: money(r.value),
      is_saldo: r.is_saldo,
      last_sold_at: r.last_sold_at,
    }));

    return {
      month: m,
      is_current_month: m === currentMonth,
      months_available: monthsBetween(firstMonth, currentMonth),
      summary: summaryFrom(c, current),
      previous: summaryFrom(prevRes.rows[0], previous),
      breakdown: {
        products: money(c.products),
        shipping: money(c.shipping),
        discounts: money(c.discounts),
        exchanges: money(c.exchanges),
        coupon_orders: Number(c.coupon_orders || 0),
      },
      by_payment: payRes.rows.map((r) => ({ method: r.method, orders: r.orders, revenue: money(r.revenue) })),
      by_origin: originRes.rows.map((r) => ({ origin: r.origin, orders: r.orders, revenue: money(r.revenue) })),
      customers: {
        new: { count: custNew ? custNew.count : 0, revenue: money(custNew && custNew.revenue) },
        returning: { count: custRet ? custRet.count : 0, revenue: money(custRet && custRet.revenue) },
      },
      daily: dailyRes.rows.map((r) => ({ day: r.day, revenue: money(r.revenue), orders: r.orders })),
      top_products: topProdRes.rows.map((r) => ({ name: r.name, qty_sold: r.qty_sold, revenue: money(r.revenue) })),
      top_customers: topCustRes.rows.map((r) => ({
        id: r.id,
        full_name: r.full_name,
        whatsapp_number: r.whatsapp_number,
        orders_count: r.orders_count,
        total_spent: money(r.total_spent),
      })),
      stale_stock: {
        total_units: staleItems.reduce((acc, i) => acc + i.stock_quantity, 0),
        total_value: money(staleRes.rows.reduce((acc, r) => acc + Math.round(Number(r.value || 0) * 100), 0) / 100),
        items: staleItems.slice(0, STALE_LIMIT),
      },
    };
  }
}

const service = new FinanceService();
service.computeRanges = computeRanges;
module.exports = service;
