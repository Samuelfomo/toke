import { Request, Response, Router } from 'express';
import { HttpStatus } from '@toke/shared';

import Ensure from '../../middle/ensured-routes.js';
import R from '../../tools/response.js';
import Renewal from '../class/Renewal.js';
import { RenewalNoticeConflictError, RenewalNoticeNotReadyError } from '../database/base_model/db.renewal.js';
import { RenewalPreviewError } from '../services/renewal-preview.js';
import { RenewalPreparationError } from '../services/renewal-preparation.js';

const router = Router();
router.get('/:licenseGuid/preview', Ensure.get(), async (req: Request, res: Response) => {
  try {
    return R.handleSuccess(res, await new Renewal().preview(req.params.licenseGuid, req.query));
  } catch (error: any) {
    if (error instanceof RenewalPreviewError)
      return R.handleError(res, HttpStatus.BAD_REQUEST, {
        code: 'renewal_preview_invalid',
        message: error.message,
      });
    console.error('Renewal preview failed:', error);
    return R.handleError(res, HttpStatus.INTERNAL_ERROR, {
      code: 'renewal_preview_failed',
      message: 'Renewal preview could not be calculated',
    });
  }
});
router.post('/:licenseGuid/issue', Ensure.post(), async (req: Request, res: Response) => {
  try {
    const result = await new Renewal().issueNotice(req.params.licenseGuid, req.body ?? {});
    return R.handleSuccess(res, result);
  } catch (error: any) {
    if (error instanceof RenewalNoticeConflictError)
      return R.handleError(res, HttpStatus.CONFLICT, { code: 'renewal_notice_idempotency_conflict', message: 'Cette clé correspond déjà à une intention de renouvellement différente.' });
    if (error instanceof RenewalNoticeNotReadyError)
      return R.handleError(res, HttpStatus.BAD_REQUEST, { code: 'renewal_notice_not_ready', message: 'La projection a changé ou ne correspond pas aux données officielles.' });
    if (error instanceof RenewalPreviewError)
      return R.handleError(res, HttpStatus.BAD_REQUEST, { code: 'renewal_notice_invalid', message: error.message });
    console.error('Renewal notice issuance failed:', error);
    return R.handleError(res, HttpStatus.INTERNAL_ERROR, { code: 'renewal_notice_issue_failed', message: 'Renewal notice could not be issued' });
  }
});
router.get('/:licenseGuid/notice/latest', Ensure.get(), async (req: Request, res: Response) => {
  try {
    return R.handleSuccess(res, await new Renewal().latestNotice(req.params.licenseGuid));
  } catch (error: any) {
    if (error instanceof RenewalPreviewError)
      return R.handleError(res, HttpStatus.BAD_REQUEST, { code: 'renewal_notice_invalid', message: error.message });
    console.error('Renewal notice lookup failed:', error);
    return R.handleError(res, HttpStatus.INTERNAL_ERROR, { code: 'renewal_notice_lookup_failed', message: 'Renewal notice could not be loaded' });
  }
});
router.post('/:licenseGuid/prepare', Ensure.post(), async (req: Request, res: Response) => {
  try {
    const callerId = (req as any).client?.id;
    if (!Number.isInteger(callerId) || callerId < 1) throw new RenewalPreparationError('Authenticated service identity unavailable');
    return R.handleSuccess(
      res,
      await new Renewal().prepare(req.params.licenseGuid, { ...(req.body ?? {}), actor_user_guid: String(callerId) }),
    );
  } catch (error: any) {
    if (error instanceof RenewalPreparationError)
      return R.handleError(res, HttpStatus.BAD_REQUEST, {
        code: 'renewal_preparation_invalid',
        message: error.message,
      });
    console.error('Renewal preparation failed:', error);
    return R.handleError(res, HttpStatus.INTERNAL_ERROR, {
      code: 'renewal_preparation_failed',
      message: 'Renewal could not be prepared',
    });
  }
});
export default router;
