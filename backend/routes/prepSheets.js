import express from 'express';
import { PrepSheetSchema } from '@preploop/contracts/jobs';
import { authenticateToken } from '../middleware/auth.ts';
import {
  isAgent,
  storageOwner,
  recoverSheet,
  downloadPrepPdf,
} from '../services/resumeGapAnalysisService.ts';
import { getSheet, removeSheet, listSheets, saveSheet } from '../services/prepSheetService.ts';

const router = express.Router();
router.use((_req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  next();
});

function action(fn) {
  return async (req, res) => {
    try {
      await fn(req, res);
    } catch {
      res.status(503).json({ error: 'Prep sheet unavailable. Please retry.' });
    }
  };
}

// Only the private FastMCP tool can submit a new sheet. Never trust a client-supplied owner.
router.post(
  '/internal',
  action(async (req, res) => {
    if (!isAgent(req.headers.authorization || '')) return res.sendStatus(401);
    const sheet = PrepSheetSchema.parse(req.body.sheet);
    let owner;
    try {
      owner = storageOwner(req.body.ticket, sheet.analysisId);
    } catch {
      return res.sendStatus(403);
    }
    await saveSheet(owner, sheet);
    res.json({ analysisId: sheet.analysisId });
  })
);

router.use(authenticateToken);
router.get(
  '/',
  action(async (req, res) => {
    const page = Number(req.query.page ?? 0);
    if (!Number.isSafeInteger(page) || page < 0 || page > 100000) return res.sendStatus(400);
    res.json(await listSheets(req.user.id, page));
  })
);

router.post(
  '/retry',
  action(async (req, res) => {
    let sheet;
    try {
      sheet = recoverSheet(req.user.id, req.body.ticket);
    } catch {
      return res.status(403).json({ error: 'Save link expired or invalid.' });
    }
    await saveSheet(req.user.id, sheet);
    res.json({ saved: true });
  })
);

router.post(
  '/pdf',
  action(async (req, res) => {
    let sheet;
    if (req.body.ticket) {
      try {
        sheet = recoverSheet(req.user.id, req.body.ticket);
      } catch {
        return res.status(403).json({ error: 'Download link expired or invalid.' });
      }
    } else {
      sheet = await getSheet(req.user.id, req.body.analysisId);
    }
    if (!sheet) return res.sendStatus(404);
    const data = await downloadPrepPdf(sheet);
    res.attachment('prep-sheet.pdf').type('application/pdf').send(data);
  })
);

router.get(
  '/:id',
  action(async (req, res) => {
    const sheet = await getSheet(req.user.id, req.params.id);
    if (!sheet) return res.sendStatus(404);
    res.json({ ...sheet, saved: true });
  })
);

router.delete(
  '/:id',
  action(async (req, res) => {
    await removeSheet(req.user.id, req.params.id);
    res.sendStatus(204);
  })
);

export default router;
