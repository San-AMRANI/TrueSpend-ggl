import { Response } from 'express';
import { AuthRequest } from '../../src/middleware/auth.js';
import { payrollService } from '../services/PayrollService.js';
import { cycleCloseoutService } from '../services/CycleCloseoutService.js';

export class PayrollController {
  async getPayrolls(req: AuthRequest, res: Response) {
    try {
      res.json(await payrollService.getPayrollsForUser(req.dbUser.id));
    } catch (error) {
      console.error(error);
      res.status(500).json({ error: 'Internal Server Error' });
    }
  }

  async createPayroll(req: AuthRequest, res: Response) {
    try {
      const payroll = await payrollService.createPayroll(req.dbUser.id, req.body);
      res.status(201).json(payroll);
    } catch (error: any) {
      res.status(400).json({ error: error?.message || 'Unable to create payroll' });
    }
  }

  async updatePayroll(req: AuthRequest, res: Response) {
    try {
      const payroll = await payrollService.updatePayroll(req.dbUser.id, req.params.id, req.body);
      res.json(payroll);
    } catch (error: any) {
      res.status(error?.message === 'Payroll not found' ? 404 : 400).json({ error: error?.message || 'Unable to update payroll' });
    }
  }

  async deletePayroll(req: AuthRequest, res: Response) {
    try {
      await payrollService.deletePayroll(req.dbUser.id, req.params.id);
      res.json({ success: true });
    } catch (error: any) {
      res.status(error?.message === 'Payroll not found' ? 404 : 400).json({ error: error?.message || 'Unable to delete payroll' });
    }
  }

  async confirmPayroll(req: AuthRequest, res: Response) {
    try {
      const result = await payrollService.confirmPayrollReceipt(req.dbUser.id, req.params.id, req.body);
      res.json(result);
    } catch (error: any) {
      res.status(error?.message === 'Payroll not found' ? 404 : 400).json({ error: error?.message || 'Unable to confirm payroll receipt' });
    }
  }

  async previewCloseout(req: AuthRequest, res: Response) {
    try {
      const preview = await cycleCloseoutService.previewMonthlyCloseout(req.dbUser.id, req.params.id, req.body || {});
      res.json(preview);
    } catch (error: any) {
      res.status(error?.message === 'Payroll not found' ? 404 : 400).json({ error: error?.message || 'Unable to preview payroll closeout' });
    }
  }
}

export const payrollController = new PayrollController();
