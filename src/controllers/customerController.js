const CustomerService = require('../services/customerService');
const OrderService = require('../services/orderService');

/** Mesma regra da "Receita" em Vendas. */
const SPENT_STATUSES = new Set(['pago', 'expedido', 'enviado', 'entregue']);

function summarizeOrders(orders) {
  const paid = orders.filter((o) => SPENT_STATUSES.has(o.status));
  const cents = paid.reduce((acc, o) => acc + Math.round(Number(o.total_amount || 0) * 100), 0);
  return {
    orders_count: orders.length,
    // Mesmo critério da coluna "Pedidos" em Clientes (total_orders).
    paid_count: paid.length,
    total_spent: cents / 100,
    last_order_at: orders.length ? orders[0].created_at : null,
  };
}

class CustomerController {
  async list(req, res, next) {
    try {
      const raw = req.query.search;
      const search = Array.isArray(raw) ? String(raw[0] ?? '').trim() : String(raw ?? '').trim();
      const customers = await CustomerService.getAllCustomers(search);
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
      res.setHeader('Pragma', 'no-cache');
      res.json(customers);
    } catch (error) { next(error); }
  }

  async show(req, res, next) {
    try {
      const { whatsapp } = req.params;
      const customer = await CustomerService.getCustomerByPhone(whatsapp);
      if (!customer) return res.status(404).json({ error: 'Cliente não encontrado.' });
      res.json(customer);
    } catch (error) { next(error); }
  }

  async orders(req, res, next) {
    try {
      const customer = await CustomerService.getCustomerByPhone(req.params.whatsapp);
      if (!customer) return res.status(404).json({ error: 'Cliente não encontrado.' });
      const orders = await OrderService.getOrdersByCustomerId(customer.id);
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
      res.setHeader('Pragma', 'no-cache');
      res.json({
        customer: {
          id: customer.id,
          full_name: customer.full_name,
          whatsapp_number: customer.whatsapp_number,
        },
        summary: summarizeOrders(orders),
        orders,
      });
    } catch (error) { next(error); }
  }

  async store(req, res, next) {
    try {
      const customer = await CustomerService.upsertCustomer(req.body || {});
      res.status(201).json(customer);
    } catch (error) {
      if (error.code === '23514') {
        return res.status(400).json({
          error: 'Formato de número inválido na base — 10–15 dígitos com país (ex.: 351912345678).',
        });
      }
      if (error.status) return res.status(error.status).json({ error: error.message });
      next(error);
    }
  }

  async destroySavedAddress(req, res, next) {
    try {
      const { whatsapp, addressId } = req.params;
      const ok = await CustomerService.deleteSavedAddress(whatsapp, addressId);
      if (!ok) return res.status(404).json({ error: 'Morada não encontrada.' });
      res.status(204).send();
    } catch (error) {
      if (error.status) return res.status(error.status).json({ error: error.message });
      next(error);
    }
  }

  async storeSavedAddress(req, res, next) {
    try {
      const detail = await CustomerService.addSavedAddress(req.params.whatsapp, req.body || {});
      res.status(201).json(detail);
    } catch (error) {
      if (error.status) return res.status(error.status).json({ error: error.message });
      next(error);
    }
  }

  async destroy(req, res, next) {
    try {
      const { whatsapp } = req.params;
      const deleted = await CustomerService.deleteCustomer(whatsapp);
      if (!deleted) return res.status(404).json({ error: 'Cliente não encontrado.' });
      res.status(204).send();
    } catch (error) { next(error); }
  }
}

module.exports = new CustomerController();