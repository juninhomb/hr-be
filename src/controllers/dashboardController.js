const DashboardService = require('../services/dashboardService');
const FinanceService = require('../services/financeService');

class DashboardController {
  async getStats(req, res, next) {
    try {
      const stats = await DashboardService.getStats();
      res.json(stats);
    } catch (error) {
      next(error);
    }
  }

  async getFinance(req, res, next) {
    try {
      const raw = req.query.month;
      const month = Array.isArray(raw) ? raw[0] : raw;
      const finance = await FinanceService.getFinance(month);
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
      res.setHeader('Pragma', 'no-cache');
      res.json(finance);
    } catch (error) {
      if (error.status === 400) return res.status(400).json({ error: error.message });
      next(error);
    }
  }
}

module.exports = new DashboardController();