import type { Request, Response } from 'express';
import { reportService } from '../services/report.service.js';
import { AppError, unauthorizedError } from '../utils/errors.js';

export const reportController = {
  async exportAnalysis(req: Request, res: Response): Promise<void> {
    if (!req.user) throw unauthorizedError('Authentication required');
    const analysisId = Array.isArray(req.params.analysisId)
      ? req.params.analysisId[0]
      : req.params.analysisId;
    const format = req.query.format === 'json' ? 'json' : 'pdf';

    try {
      const report = await reportService.generateAnalysisReport(analysisId, req.user.id, format);
      res.setHeader('Content-Type', report.contentType);
      res.setHeader('Content-Disposition', `attachment; filename="${report.filename}"`);
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).send(report.body);
    } catch (err) {
      if (err instanceof AppError) throw err;
      throw new AppError({
        status: 500,
        message: 'Failed to generate forensic report.',
        code: 'REPORT_GENERATION_FAILED',
      });
    }
  },
};
