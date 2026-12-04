import { NextFunction, Request, Response, Router } from 'express';
import Ensure from '@toke/api/dist/middle/ensured-routes.js';
import R from '@toke/api/dist/tools/response.js';
import { HttpStatus } from '@toke/shared';

import { TenantConfig } from '../tools/tenant.config.js';
import {
  handleBffRouteError,
  relayTenantApiResponse,
  tenantReference,
} from '../tools/bff.proxy.response.js';
import {
  getLicenseTenantContext,
  requireGlobalLicenseGuid,
} from '../tools/license.tenant.context.js';
import { LicenseService } from '../services/license.service.js';

const router = Router();

function rejectScope(res: Response, message: string): void {
  R.handleError(res, HttpStatus.FORBIDDEN, {
    code: 'BFF_LICENSE_SCOPE_FORBIDDEN',
    message,
  });
}

function sessionToken(req: Request): string | null {
  return /^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/.exec(req.header('authorization') || '')?.[1] ?? null;
}

async function renewalScope(req: Request) {
  const token = sessionToken(req);
  if (!token) return { status: 401, response: { code: 'user_token_required' } };
  return await LicenseService.getRenewalScope(tenantReference(req), token);
}

async function requireAdminRh(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const scoped = await renewalScope(req);
    if (scoped.status < 200 || scoped.status >= 300) {
      relayTenantApiResponse(res, scoped);
      return;
    }
    if ((scoped.response as any)?.role !== 'ADMIN-RH') {
      rejectScope(res, 'Only an authorized Admin-RH may access organization-wide license data.');
      return;
    }
    next();
  } catch (error: unknown) {
    handleBffRouteError(res, error, 'BFF_LICENSE_SCOPE_CHECK_FAILED');
  }
}

function authorizedUserGuids(scope: any): Set<string> {
  return new Set((Array.isArray(scope?.employees) ? scope.employees : []).map((employee: any) => String(employee.guid)));
}

router.get(
  '/license-renewals/:licenseGuid/projection',
  TenantConfig.authenticate,
  TenantConfig.authenticateUser,
  Ensure.get(),
  async (req: Request, res: Response): Promise<void> => {
    try {
      const scope = await resolveScope(req);
      const globalLicenseGuid = requireGlobalLicenseGuid(scope);
      if (String(req.params.licenseGuid) !== globalLicenseGuid) {
        rejectScope(res, 'The requested global license does not belong to the authenticated tenant.');
        return;
      }
      const token = sessionToken(req);
      if (!token) {
        rejectScope(res, 'A verified user session is required for a renewal projection.');
        return;
      }
      const scopeQuery = req.query.scope;
      if (scopeQuery !== undefined && scopeQuery !== 'ORGANIZATION' && scopeQuery !== 'TEAM') {
        rejectScope(res, 'The requested renewal projection scope is invalid.');
        return;
      }
      relayTenantApiResponse(
        res,
        await LicenseService.renewalProjection(tenantReference(req), globalLicenseGuid, token, {
          billing_cycle_months: req.query.billing_cycle_months,
          requested_seats: req.query.requested_seats,
        }, scopeQuery as 'ORGANIZATION' | 'TEAM' | undefined),
      );
    } catch (error: unknown) {
      handleBffRouteError(res, error, 'BFF_LICENSE_RENEWAL_PROJECTION_FAILED');
    }
  },
);

router.post(
  '/license-renewals/:licenseGuid/issue',
  TenantConfig.authenticate,
  TenantConfig.authenticateUser,
  Ensure.post(),
  async (req: Request, res: Response): Promise<void> => {
    try {
      const scope = await resolveScope(req);
      const globalLicenseGuid = requireGlobalLicenseGuid(scope);
      if (String(req.params.licenseGuid) !== globalLicenseGuid) {
        rejectScope(res, 'The requested global license does not belong to the authenticated tenant.');
        return;
      }
      const token = sessionToken(req);
      const key = req.header('idempotency-key') || req.body?.idempotency_key;
      if (!token || typeof key !== 'string' || !/^[A-Za-z0-9._:-]{16,128}$/.test(key)) {
        R.handleError(res, HttpStatus.BAD_REQUEST, { code: 'renewal_notice_request_invalid', message: 'A user session and idempotency key are required.' });
        return;
      }
      relayTenantApiResponse(res, await LicenseService.issueRenewalNotice(tenantReference(req), globalLicenseGuid, token, key, {
        billing_cycle_months: req.body?.billing_cycle_months,
        requested_seats: req.body?.requested_seats,
      }));
    } catch (error: unknown) {
      handleBffRouteError(res, error, 'BFF_LICENSE_RENEWAL_NOTICE_ISSUE_FAILED');
    }
  },
);

router.get(
  '/license-renewals/:licenseGuid/notice/latest',
  TenantConfig.authenticate,
  TenantConfig.authenticateUser,
  Ensure.get(),
  async (req: Request, res: Response): Promise<void> => {
    try {
      const scope = await resolveScope(req);
      const globalLicenseGuid = requireGlobalLicenseGuid(scope);
      if (String(req.params.licenseGuid) !== globalLicenseGuid) {
        rejectScope(res, 'The requested global license does not belong to the authenticated tenant.');
        return;
      }
      const token = sessionToken(req);
      if (!token) { rejectScope(res, 'A verified user session is required.'); return; }
      const userScope = await LicenseService.getRenewalScope(tenantReference(req), token, 'ORGANIZATION');
      if (userScope.status < 200 || userScope.status >= 300) { relayTenantApiResponse(res, userScope); return; }
      if ((userScope.response as any)?.role !== 'ADMIN-RH') { rejectScope(res, 'Only an authorized Admin-RH may access the issued organization notice.'); return; }
      relayTenantApiResponse(res, await LicenseService.latestRenewalNotice(globalLicenseGuid));
    } catch (error: unknown) {
      handleBffRouteError(res, error, 'BFF_LICENSE_RENEWAL_NOTICE_LOOKUP_FAILED');
    }
  },
);

async function resolveScope(req: Request) {
  return await getLicenseTenantContext(tenantReference(req));
}

router.get(
  '/tenant/:tenantGuid/license-status',
  TenantConfig.authenticate,
  Ensure.get(),
  async (req: Request, res: Response): Promise<void> => {
    try {
      const scope = await resolveScope(req);
      if (String(req.params.tenantGuid) !== scope.tenantGuid) {
        rejectScope(res, 'The requested tenant does not match the authenticated tenant.');
        return;
      }

      relayTenantApiResponse(res, await LicenseService.getTenantLicenseStatus(scope.tenantGuid));
    } catch (error: unknown) {
      handleBffRouteError(res, error, 'BFF_LICENSE_STATUS_FAILED');
    }
  },
);

router.post(
  '/global-license/',
  TenantConfig.authenticate,
  Ensure.post(),
  async (req: Request, res: Response): Promise<void> => {
    try {
      const scope = await resolveScope(req);
      relayTenantApiResponse(
        res,
        await LicenseService.createSubscription(scope.tenantGuid, req.body),
      );
    } catch (error: unknown) {
      handleBffRouteError(res, error, 'BFF_LICENSE_SUBSCRIPTION_CREATE_FAILED');
    }
  },
);

router.patch(
  '/tenant/:tenantGuid/subdomain',
  TenantConfig.authenticate,
  Ensure.patch(),
  async (req: Request, res: Response): Promise<void> => {
    try {
      const scope = await resolveScope(req);
      if (String(req.params.tenantGuid) !== scope.tenantGuid) {
        rejectScope(res, 'The requested tenant does not match the authenticated tenant.');
        return;
      }

      relayTenantApiResponse(
        res,
        await LicenseService.provisionSubdomain(scope.tenantGuid, req.body),
      );
    } catch (error: unknown) {
      handleBffRouteError(res, error, 'BFF_LICENSE_SUBDOMAIN_PROVISION_FAILED');
    }
  },
);

router.get(
  '/payment-method/active/true',
  TenantConfig.authenticate,
  Ensure.get(),
  async (_req: Request, res: Response): Promise<void> => {
    try {
      relayTenantApiResponse(res, await LicenseService.listActivePaymentMethods());
    } catch (error: unknown) {
      handleBffRouteError(res, error, 'BFF_PAYMENT_METHOD_ACTIVE_LIST_FAILED');
    }
  },
);

router.get(
  '/payment-method/currency/:currency',
  TenantConfig.authenticate,
  Ensure.get(),
  async (req: Request, res: Response): Promise<void> => {
    try {
      relayTenantApiResponse(
        res,
        await LicenseService.listPaymentMethodsByCurrency(req.params.currency as string),
      );
    } catch (error: unknown) {
      handleBffRouteError(res, error, 'BFF_PAYMENT_METHOD_CURRENCY_LIST_FAILED');
    }
  },
);

router.get(
  '/employee-license/global/:licenseGuid',
  TenantConfig.authenticate,
  TenantConfig.authenticateUser,
  Ensure.get(),
  async (req: Request, res: Response): Promise<void> => {
    try {
      const scope = await resolveScope(req);
      const globalLicenseGuid = requireGlobalLicenseGuid(scope);
      if (String(req.params.licenseGuid) !== globalLicenseGuid) {
        rejectScope(
          res,
          'The requested global license does not belong to the authenticated tenant.',
        );
        return;
      }
      const scoped = await renewalScope(req);
      if (scoped.status < 200 || scoped.status >= 300) return relayTenantApiResponse(res, scoped);
      const allowed = authorizedUserGuids(scoped.response);
      const result = await LicenseService.listEmployeeLicenses(globalLicenseGuid);
      if (result.status >= 200 && result.status < 300) {
        const payload = result.response as any;
        const items = Array.isArray(payload?.items) ? payload.items.filter((row: any) => allowed.has(String(row.employee))) : [];
        return R.handleSuccess(res, { ...payload, items, count: items.length, pagination: { ...payload.pagination, count: items.length } });
      }
      relayTenantApiResponse(res, result);
    } catch (error: unknown) {
      handleBffRouteError(res, error, 'BFF_EMPLOYEE_LICENSE_LIST_FAILED');
    }
  },
);

router.get(
  '/employee-license/employee/:employeeGuid',
  TenantConfig.authenticate,
  TenantConfig.authenticateUser,
  Ensure.get(),
  async (req: Request, res: Response): Promise<void> => {
    try {
      const scope = await resolveScope(req);
      const globalLicenseGuid = requireGlobalLicenseGuid(scope);
      const scoped = await renewalScope(req);
      if (scoped.status < 200 || scoped.status >= 300) return relayTenantApiResponse(res, scoped);
      if (!authorizedUserGuids(scoped.response).has(String(req.params.employeeGuid))) {
        rejectScope(res, 'The requested employee is outside the authenticated user perimeter.');
        return;
      }
      relayTenantApiResponse(
        res,
        await LicenseService.getEmployeeLicenseByEmployee(
          req.params.employeeGuid as string,
          globalLicenseGuid,
        ),
      );
    } catch (error: unknown) {
      handleBffRouteError(res, error, 'BFF_EMPLOYEE_LICENSE_BY_EMPLOYEE_FAILED');
    }
  },
);

router.get(
  '/employee-license/:employeeLicenseGuid',
  TenantConfig.authenticate,
  TenantConfig.authenticateUser,
  Ensure.get(),
  async (req: Request, res: Response): Promise<void> => {
    try {
      const scope = await resolveScope(req);
      const globalLicenseGuid = requireGlobalLicenseGuid(scope);
      const scoped = await renewalScope(req);
      if (scoped.status < 200 || scoped.status >= 300) return relayTenantApiResponse(res, scoped);
      const result = await LicenseService.getEmployeeLicense(req.params.employeeLicenseGuid as string, globalLicenseGuid);
      if (result.status >= 200 && result.status < 300 && !authorizedUserGuids(scoped.response).has(String((result.response as any)?.employee))) {
        rejectScope(res, 'The requested employee license is outside the authenticated user perimeter.');
        return;
      }
      relayTenantApiResponse(res, result);
    } catch (error: unknown) {
      handleBffRouteError(res, error, 'BFF_EMPLOYEE_LICENSE_GET_FAILED');
    }
  },
);

router.get(
  '/license-renewals/:licenseGuid/preview',
  TenantConfig.authenticate,
  TenantConfig.authenticateUser,
  requireAdminRh,
  Ensure.get(),
  async (req: Request, res: Response): Promise<void> => {
    try {
      const scope = await resolveScope(req);
      const globalLicenseGuid = requireGlobalLicenseGuid(scope);
      if (String(req.params.licenseGuid) !== globalLicenseGuid) {
        rejectScope(
          res,
          'The requested global license does not belong to the authenticated tenant.',
        );
        return;
      }
      relayTenantApiResponse(
        res,
        await LicenseService.previewRenewal(globalLicenseGuid, {
          billing_cycle_months: req.query.billing_cycle_months,
          requested_seats: req.query.requested_seats,
        }),
      );
    } catch (error: unknown) {
      handleBffRouteError(res, error, 'BFF_LICENSE_RENEWAL_PREVIEW_FAILED');
    }
  },
);

router.post(
  '/license-renewals/:licenseGuid/prepare',
  TenantConfig.authenticate,
  TenantConfig.authenticateUser,
  requireAdminRh,
  Ensure.post(),
  async (req: Request, res: Response): Promise<void> => {
    try {
      const scope = await resolveScope(req);
      const globalLicenseGuid = requireGlobalLicenseGuid(scope);
      if (String(req.params.licenseGuid) !== globalLicenseGuid) {
        rejectScope(
          res,
          'The requested global license does not belong to the authenticated tenant.',
        );
        return;
      }
      relayTenantApiResponse(res, await LicenseService.prepareRenewal(globalLicenseGuid, req.body));
    } catch (error: unknown) {
      handleBffRouteError(res, error, 'BFF_LICENSE_RENEWAL_PREPARE_FAILED');
    }
  },
);

router.get(
  '/cash-installments/:transactionGuid/balance',
  TenantConfig.authenticate,
  TenantConfig.authenticateUser,
  requireAdminRh,
  Ensure.get(),
  async (req: Request, res: Response): Promise<void> => {
    try {
      const scope = await resolveScope(req);
      const globalLicenseGuid = requireGlobalLicenseGuid(scope);
      relayTenantApiResponse(
        res,
        await LicenseService.getCashInstallmentBalance(
          req.params.transactionGuid as string,
          globalLicenseGuid,
        ),
      );
    } catch (error: unknown) {
      handleBffRouteError(res, error, 'BFF_CASH_INSTALLMENT_BALANCE_FAILED');
    }
  },
);

router.get(
  '/activity-monitoring/licenses/:licenseGuid/monthly-usage',
  TenantConfig.authenticate,
  TenantConfig.authenticateUser,
  requireAdminRh,
  Ensure.get(),
  async (req: Request, res: Response): Promise<void> => {
    try {
      const scope = await resolveScope(req);
      const globalLicenseGuid = requireGlobalLicenseGuid(scope);
      if (String(req.params.licenseGuid) !== globalLicenseGuid) {
        rejectScope(
          res,
          'The requested global license does not belong to the authenticated tenant.',
        );
        return;
      }

      relayTenantApiResponse(
        res,
        await LicenseService.getMonthlyUsage(globalLicenseGuid, req.query),
      );
    } catch (error: unknown) {
      handleBffRouteError(res, error, 'BFF_LICENSE_MONTHLY_USAGE_FAILED');
    }
  },
);

router.get(
  '/license-admin/licenses/:licenseGuid/monthly-preview',
  TenantConfig.authenticate,
  TenantConfig.authenticateUser,
  requireAdminRh,
  Ensure.get(),
  async (req: Request, res: Response): Promise<void> => {
    try {
      const scope = await resolveScope(req);
      const globalLicenseGuid = requireGlobalLicenseGuid(scope);
      if (String(req.params.licenseGuid) !== globalLicenseGuid) {
        rejectScope(
          res,
          'The requested global license does not belong to the authenticated tenant.',
        );
        return;
      }

      relayTenantApiResponse(
        res,
        await LicenseService.getMonthlyPreview(globalLicenseGuid, req.query),
      );
    } catch (error: unknown) {
      handleBffRouteError(res, error, 'BFF_LICENSE_MONTHLY_PREVIEW_FAILED');
    }
  },
);

router.get(
  '/license-admin/licenses/:licenseGuid/access',
  TenantConfig.authenticate,
  TenantConfig.authenticateUser,
  requireAdminRh,
  Ensure.get(),
  async (req: Request, res: Response): Promise<void> => {
    try {
      const scope = await resolveScope(req);
      const globalLicenseGuid = requireGlobalLicenseGuid(scope);
      if (String(req.params.licenseGuid) !== globalLicenseGuid) {
        rejectScope(
          res,
          'The requested global license does not belong to the authenticated tenant.',
        );
        return;
      }

      relayTenantApiResponse(
        res,
        await LicenseService.getLicenseAccess(
          scope.tenantGuid,
          globalLicenseGuid,
          req.query as Record<string, unknown>,
        ),
      );
    } catch (error: unknown) {
      handleBffRouteError(res, error, 'BFF_LICENSE_ACCESS_FAILED');
    }
  },
);

router.get(
  '/license-admin/licenses/:licenseGuid/events',
  TenantConfig.authenticate,
  TenantConfig.authenticateUser,
  requireAdminRh,
  Ensure.get(),
  async (req: Request, res: Response): Promise<void> => {
    try {
      const scope = await resolveScope(req);
      const globalLicenseGuid = requireGlobalLicenseGuid(scope);
      if (String(req.params.licenseGuid) !== globalLicenseGuid) {
        rejectScope(
          res,
          'The requested global license does not belong to the authenticated tenant.',
        );
        return;
      }

      relayTenantApiResponse(
        res,
        await LicenseService.getLicenseEvents(
          scope.tenantGuid,
          globalLicenseGuid,
          req.query as Record<string, unknown>,
        ),
      );
    } catch (error: unknown) {
      handleBffRouteError(res, error, 'BFF_LICENSE_EVENTS_FAILED');
    }
  },
);

export default router;
