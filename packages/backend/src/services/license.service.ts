import type { TenantApiResult } from './tenant.api.proxy.service.js';
import { masterApiRequest } from './master.api.proxy.service.js';
import { tenantApiRequest } from './tenant.api.proxy.service.js';
import { getLicenseIssuerConfiguration } from './license-commercial-config.js';

function forbidden(message: string): TenantApiResult {
  return {
    status: 403,
    response: {
      code: 'BFF_LICENSE_SCOPE_FORBIDDEN',
      message,
    },
  };
}

function extractGuid(value: unknown): string | null {
  if (typeof value === 'string' || typeof value === 'number') {
    return String(value);
  }

  if (value && typeof value === 'object') {
    const candidate = value as Record<string, unknown>;
    if (typeof candidate.guid === 'string' || typeof candidate.guid === 'number') {
      return String(candidate.guid);
    }
  }

  return null;
}

function globalLicenseFromEmployeePayload(payload: unknown): string | null {
  if (!payload || typeof payload !== 'object') return null;
  const source = payload as Record<string, unknown>;
  return extractGuid(source.global_license);
}

function globalLicenseFromTransactionPayload(payload: unknown): string | null {
  if (!payload || typeof payload !== 'object') return null;
  const source = payload as Record<string, unknown>;
  const billingCycle = source.billing_cycle;

  if (!billingCycle || typeof billingCycle !== 'object') return null;
  return extractGuid((billingCycle as Record<string, unknown>).global_license);
}

export class LicenseService {
  static async getRenewalScope(
    reference: string,
    sessionToken: string,
    requestedScope?: 'ORGANIZATION' | 'TEAM',
  ): Promise<TenantApiResult> {
    return await tenantApiRequest(reference, {
      method: 'GET',
      url: '/license-renewal/projection-scope',
      params: requestedScope ? { scope: requestedScope } : undefined,
      headers: { 'x-toke-user-session': sessionToken },
    });
  }
  static async getTenantLicenseStatus(tenantGuid: string): Promise<TenantApiResult> {
    return await masterApiRequest({
      method: 'GET',
      url: `/tenant/${tenantGuid}/license-status`,
    });
  }

  static async createSubscription(tenantGuid: string, payload: unknown): Promise<TenantApiResult> {
    const body = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : {};

    return await masterApiRequest({
      method: 'POST',
      url: '/global-license/',
      data: {
        ...body,
        tenant: Number(tenantGuid),
      },
    });
  }

  static async provisionSubdomain(tenantGuid: string, payload: unknown): Promise<TenantApiResult> {
    return await masterApiRequest({
      method: 'PATCH',
      url: `/tenant/${tenantGuid}/subdomain`,
      data: payload,
    });
  }

  static async listActivePaymentMethods(): Promise<TenantApiResult> {
    return await masterApiRequest({
      method: 'GET',
      url: '/payment-method/active/true',
    });
  }

  static async listPaymentMethodsByCurrency(currency: string): Promise<TenantApiResult> {
    return await masterApiRequest({
      method: 'GET',
      url: `/payment-method/currency/${encodeURIComponent(currency)}`,
    });
  }

  static async listEmployeeLicenses(globalLicenseGuid: string): Promise<TenantApiResult> {
    return await masterApiRequest({
      method: 'GET',
      url: `/employee-license/global/${globalLicenseGuid}`,
    });
  }

  static async renewalProjection(
    reference: string,
    globalLicenseGuid: string,
    sessionToken: string,
    selection: Record<string, unknown> = {},
    requestedScope?: 'ORGANIZATION' | 'TEAM',
  ): Promise<TenantApiResult> {
    const scopeResult = await this.getRenewalScope(reference, sessionToken, requestedScope);
    if (scopeResult.status < 200 || scopeResult.status >= 300) return scopeResult;
    const scope = scopeResult.response as any;
    if (!['ADMIN-RH', 'MANAGER'].includes(scope?.role)) {
      return { status: 403, response: { code: 'BFF_LICENSE_SCOPE_FORBIDDEN', message: 'Renewal scope is not authorized.' } };
    }
    const adminRh = scope.role === 'ADMIN-RH';
    const [previewResult, licenseResult] = await Promise.all([
      this.previewRenewal(globalLicenseGuid, adminRh ? selection : {}),
      masterApiRequest({ method: 'GET', url: `/global-license/${globalLicenseGuid}` }),
    ]);
    for (const result of [previewResult, licenseResult]) {
      if (result.status < 200 || result.status >= 300) return result;
    }

    const preview = previewResult.response as any;
    const globalLicense = licenseResult.response as any;
    const scopedUsers = new Map<string, any>(
      (Array.isArray(scope.employees) ? scope.employees : []).map((employee: any) => [String(employee.guid), employee]),
    );
    const licensedEmployees: any[] = [];
    for (let offset = 0; ; offset += 500) {
      const page = await masterApiRequest({
        method: 'GET',
        url: `/employee-license/global/${globalLicenseGuid}`,
        params: { offset, limit: 500 },
      });
      if (page.status < 200 || page.status >= 300) return page;
      const items = Array.isArray((page.response as any)?.items) ? (page.response as any).items : [];
      licensedEmployees.push(...items);
      if (items.length < 500) break;
      if (offset >= 50000) return { status: 503, response: { code: 'renewal_projection_incomplete', message: 'License projection incomplete.' } };
    }

    const activityRows = new Map<string, any>(
      (Array.isArray(preview.reference_employees) ? preview.reference_employees : [])
        .map((row: any) => [String(row.employee_license_guid), row]),
    );
    const licensesByGuid = new Map<string, any>(licensedEmployees.map((license: any) => [String(license.guid), license]));
    const licensesByUser = new Map<string, any[]>();
    for (const license of licensedEmployees) {
      const userGuid = String(license.employee);
      if (!scopedUsers.has(userGuid)) continue;
      const list = licensesByUser.get(userGuid) ?? [];
      list.push(license);
      licensesByUser.set(userGuid, list);
    }
    const employees: Array<Record<string, any>> = [...licensesByUser.entries()].map(([userGuid, licenses]) => {
      const profile = scopedUsers.get(userGuid);
      const duplicate = licenses.length > 1;
      const license = duplicate ? null : licenses[0];
      const observed = license ? activityRows.get(String(license.guid)) : null;
      return {
        employee_guid: userGuid,
        employee_license_guid: license ? String(license.guid) : null,
        name: [profile.first_name, profile.last_name].filter(Boolean).join(' ') || null,
        employee_code: profile.employee_code ?? license?.employee_code ?? null,
        team_names: profile.team_names ?? [],
        department: profile.department ?? null,
        contractual_status: license?.contractual_status ?? null,
        billing_status: license?.computed_billing_status ?? null,
        employee_currently_active: profile.active === true && profile.deleted !== true,
        activity: observed ? {
          active_days: observed.active_days,
          last_activity: observed.last_activity ?? null,
          active_days_last_7_days: observed.active_days_last_7_days ?? null,
          active_days_with_last_signal_during_leave: observed.active_days_with_last_signal_during_leave ?? null,
        } : null,
        activity_status: duplicate ? 'MULTIPLE_LICENSE_RECORDS' : observed ? 'OBSERVED' : 'NO_REFERENCE_ROW',
        inclusion_reason: duplicate
          ? 'MULTIPLE_LICENSE_RECORDS_REQUIRE_REVIEW'
          : !observed
            ? 'REFERENCE_ACTIVITY_UNAVAILABLE'
            : Number(observed.active_days) > 0
              ? 'ACTIVITY_SIGNAL_IN_REFERENCE_PERIOD'
              : 'NO_ACTIVITY_SIGNAL_IN_REFERENCE_PERIOD',
      };
    });
    const unmatchedHistoricalActivity: any[] = [];
    if (adminRh) {
      for (const [licenseGuid, row] of activityRows) {
        if (Number(row.active_days) <= 0 || employees.some((employee) => employee.employee_license_guid === licenseGuid)) continue;
        const license = licensesByGuid.get(licenseGuid);
        const employeeGuid = license ? String(license.employee) : null;
        // Keep the historical seat in the count, but leave its identity explicitly unresolved.
        employees.push({
          employee_guid: employeeGuid,
          employee_license_guid: licenseGuid,
          name: null,
          employee_code: license?.employee_code ?? null,
          team_names: [], department: null,
          contractual_status: row.contractual_status ?? license?.contractual_status ?? null,
          billing_status: license?.computed_billing_status ?? null,
          employee_currently_active: false,
          activity: { active_days: row.active_days, last_activity: row.last_activity ?? null,
            active_days_last_7_days: row.active_days_last_7_days ?? null,
            active_days_with_last_signal_during_leave: row.active_days_with_last_signal_during_leave ?? null },
          activity_status: 'HISTORICAL_PROFILE_UNAVAILABLE',
          inclusion_reason: 'HISTORICAL_ACTIVITY_IDENTITY_UNRESOLVED',
        });
        unmatchedHistoricalActivity.push({ employee_guid: employeeGuid, employee_license_guid: licenseGuid,
          employee_code: license?.employee_code ?? null, active_days: row.active_days });
      }
    }
    const mappedHistoricalActivity = adminRh
      ? unmatchedHistoricalActivity.length === 0 && [...activityRows.entries()].filter(([, row]) => Number(row.active_days) > 0)
        .every(([licenseGuid]) => employees.some((employee) => employee.employee_license_guid === licenseGuid && !!employee.name))
      : true;
    const tenant = globalLicense.tenant ?? {};
    return {
      status: 200,
      response: {
        generated_at: new Date().toISOString(),
        reference: `LICENSE-${globalLicenseGuid}`,
        issuer: getLicenseIssuerConfiguration(),
        organization: {
          name: tenant.name ?? null,
          short_name: tenant.short_name ?? null,
          registration_number: tenant.registration_number ?? null,
          country_code: tenant.country_code ?? null,
          timezone: preview.calendar_timezone ?? null,
          ...(adminRh ? {
            billing_address: tenant.billing_address ?? null,
            billing_email: tenant.billing_email ?? null,
            billing_phone: tenant.billing_phone ?? null,
            tax_number: tenant.tax_number ?? null,
          } : {}),
        },
        scope: { role: scope.role, type: scope.scope, team_financial_allocation: adminRh ? 'GLOBAL' : 'NOT_AVAILABLE' },
        offer: globalLicense.license_type ?? null,
        renewal_duration_months: adminRh ? preview.billing_cycle_months ?? null : null,
        current_period: { start: globalLicense.current_period_start ?? null, end: globalLicense.current_period_end ?? null },
        next_period: { start: preview.period_start ?? null, end: preview.period_end ?? null },
        reference_period: {
          start: preview.reference_period_start ?? null,
          end: preview.reference_period_end ?? null,
          closed: preview.reference_period_closed === true,
          completeness: preview.data_completeness ?? 'NOT_ATTESTED',
          provisional: preview.suggested_seats_provisional === true,
        },
        capacity: adminRh ? {
          minimum_seats: preview.minimum_seats ?? null,
          paid_seats: globalLicense.total_seats_purchased ?? null,
          proposed_seats: preview.requested_seats ?? null,
          suggested_seats: preview.suggested_seats ?? null,
          active_employees_observed: preview.billable_employees ?? null,
        } : null,
        financial: adminRh ? {
          currency: preview.billing_currency_code ?? null,
          unit_price_usd: preview.unit_price_usd ?? null,
          unit_price_local: preview.unit_price_local ?? null,
          available_payment_methods: preview.available_payment_methods ?? [],
          subtotal_usd: preview.subtotal_usd ?? null,
          subtotal_local: preview.subtotal_local ?? null,
          tax_amount_usd: preview.tax_amount_usd ?? null,
          tax_amount_local: preview.tax_amount_local ?? null,
          total_amount_usd: preview.total_amount_usd ?? null,
          total_amount_local: preview.total_amount_local ?? null,
          taxes: preview.tax_rules_applied ?? [],
          amounts: preview.amounts ?? null,
          local_rounding: preview.local_rounding ?? null,
          exchange_rate_used: preview.exchange_rate_used ?? null,
          exchange_rate_guid: preview.exchange_rate_guid ?? null,
          payment_due_date: preview.payment_due_date ?? null,
          grace_days: preview.grace_days ?? null,
          reconciliation_required: preview.reconciliation_required === true,
          estimate: preview.is_estimate === true,
        } : null,
        employees,
        unmatched_historical_activity: unmatchedHistoricalActivity,
        identity_mapping_complete: employees.length === licensedEmployees.filter((license: any) => scopedUsers.has(String(license.employee))).length && mappedHistoricalActivity,
        warnings: [preview.warning].filter(Boolean),
        data_completeness: preview.data_completeness ?? 'NOT_ATTESTED',
        provisional: preview.suggested_seats_provisional === true,
        transaction_created: false,
      },
    };
  }

  static async issueRenewalNotice(
    reference: string,
    globalLicenseGuid: string,
    sessionToken: string,
    idempotencyKey: string,
    selection: Record<string, unknown> = {},
  ): Promise<TenantApiResult> {
    const scopeResult = await this.getRenewalScope(reference, sessionToken, 'ORGANIZATION');
    if (scopeResult.status < 200 || scopeResult.status >= 300) return scopeResult;
    const scope = scopeResult.response as any;
    if (scope?.role !== 'ADMIN-RH' || scope?.scope !== 'ORGANIZATION' || !scope?.actor_guid)
      return { status: 403, response: { code: 'BFF_LICENSE_SCOPE_FORBIDDEN', message: 'An organization Admin-RH session is required.' } };
    const projected = await this.renewalProjection(reference, globalLicenseGuid, sessionToken, selection, 'ORGANIZATION');
    if (projected.status < 200 || projected.status >= 300) return projected;
    const data = projected.response as any;
    const blockers: string[] = [];
    for (const field of ['legal_name','address','phone','email','website','registration_number','tax_number'])
      if (!data?.issuer?.[field]) blockers.push('La configuration commerciale de l’émetteur est incomplète.');
    if (!Array.isArray(data?.financial?.available_payment_methods) ||
      !data.financial.available_payment_methods.some((method: any) => String(method.method_type).toUpperCase() === 'CASH'))
      blockers.push('Aucun règlement comptant auprès d’un représentant habilité n’est configuré. Les modalités Mobile Money et bancaires ne comportent pas de coordonnées bénéficiaires vérifiées.');
    if (data?.financial?.reconciliation_required) blockers.push('La période de couverture nécessite une décision de régularisation.');
    if (data?.reference_period?.closed !== true || data?.provisional === true)
      blockers.push('La période d’activité de référence n’est pas clôturée ou les données restent provisoires.');
    if (data?.identity_mapping_complete !== true) {
      const missing = Array.isArray(data?.unmatched_historical_activity) ? data.unmatched_historical_activity : [];
      const identities = missing.map((item: any) => item.employee_code || `licence ${item.employee_license_guid}`).join(', ');
      blockers.push(`Les identités historiques ne sont pas rapprochées${identities ? ` : ${identities}` : ''}.`);
    }
    const active = (data?.employees ?? []).filter((employee: any) => Number(employee.activity?.active_days) > 0).length;
    if (!Number.isInteger(data?.capacity?.active_employees_observed) || active !== data.capacity.active_employees_observed)
      blockers.push('Le nombre de collaborateurs retenu ne correspond pas à l’annexe nominative.');
    if (Number.isNaN(Date.parse(data?.generated_at)) || Number.isNaN(Date.parse(data?.next_period?.start)) ||
      Number.isNaN(Date.parse(data?.next_period?.end)) || Date.parse(data.next_period.end) <= Date.parse(data.next_period.start) ||
      Date.parse(data.next_period.start) <= Date.parse(data.generated_at))
      blockers.push('La période proposée a commencé ou n’est pas vérifiable.');
    if (!Number.isInteger(data?.capacity?.minimum_seats) || !Number.isInteger(data?.capacity?.proposed_seats) ||
      data.capacity.proposed_seats < data.capacity.minimum_seats || data.capacity.proposed_seats < data.capacity.active_employees_observed)
      blockers.push('La capacité retenue ne couvre pas le minimum contractuel et les collaborateurs comptabilisés.');
    const missingAmount = (value: unknown) => value === null || value === undefined || value === '';
    if (!data?.financial?.currency || missingAmount(data?.financial?.unit_price_local) ||
      missingAmount(data?.financial?.subtotal_local) || missingAmount(data?.financial?.tax_amount_local) || missingAmount(data?.financial?.total_amount_local))
      blockers.push('Les valeurs financières locales nécessaires à l’avis ne sont pas complètes.');
    if (blockers.length) return { status: 422, response: { code: 'renewal_notice_not_ready', message: 'L’avis ne peut pas être émis.', details: { blockers } } };
    data.financial.available_payment_methods = data.financial.available_payment_methods.filter(
      (method: any) => String(method.method_type).toUpperCase() === 'CASH',
    );
    return await masterApiRequest({
      method: 'POST', url: `/license-renewals/${globalLicenseGuid}/issue`,
      data: { actor_guid: String(scope.actor_guid), idempotency_key: idempotencyKey, snapshot: data },
    });
  }

  static async latestRenewalNotice(globalLicenseGuid: string): Promise<TenantApiResult> {
    return await masterApiRequest({ method: 'GET', url: `/license-renewals/${globalLicenseGuid}/notice/latest` });
  }

  static async getEmployeeLicense(
    employeeLicenseGuid: string,
    expectedGlobalLicenseGuid: string,
  ): Promise<TenantApiResult> {
    const result = await masterApiRequest({
      method: 'GET',
      url: `/employee-license/${employeeLicenseGuid}`,
    });

    if (result.status >= 200 && result.status < 300) {
      const actual = globalLicenseFromEmployeePayload(result.response);
      if (!actual || actual !== expectedGlobalLicenseGuid) {
        return forbidden(
          'The requested employee license does not belong to the authenticated tenant.',
        );
      }
    }

    return result;
  }

  static async getEmployeeLicenseByEmployee(
    employeeGuid: string,
    expectedGlobalLicenseGuid: string,
  ): Promise<TenantApiResult> {
    const result = await masterApiRequest({
      method: 'GET',
      url: `/employee-license/employee/${employeeGuid}`,
    });

    if (result.status >= 200 && result.status < 300) {
      const actual = globalLicenseFromEmployeePayload(result.response);
      if (!actual || actual !== expectedGlobalLicenseGuid) {
        return forbidden(
          'The requested employee does not belong to the authenticated license scope.',
        );
      }
    }

    return result;
  }

  static async previewRenewal(
    globalLicenseGuid: string,
    selection: Record<string, unknown> = {},
  ): Promise<TenantApiResult> {
    return await masterApiRequest({
      method: 'GET',
      url: `/license-renewals/${globalLicenseGuid}/preview`,
      params: selection,
    });
  }

  static async prepareRenewal(
    globalLicenseGuid: string,
    payload: unknown,
  ): Promise<TenantApiResult> {
    return await masterApiRequest({
      method: 'POST',
      url: `/license-renewals/${globalLicenseGuid}/prepare`,
      data: payload,
    });
  }

  static async getCashInstallmentBalance(
    transactionGuid: string,
    expectedGlobalLicenseGuid: string,
  ): Promise<TenantApiResult> {
    // Avant de retourner un solde, on vérifie l'appartenance via la transaction master.
    const transaction = await masterApiRequest({
      method: 'GET',
      url: `/payment-transaction/${transactionGuid}`,
    });

    if (transaction.status < 200 || transaction.status >= 300) {
      return transaction;
    }

    const actual = globalLicenseFromTransactionPayload(transaction.response);
    if (!actual || actual !== expectedGlobalLicenseGuid) {
      return forbidden(
        'The requested payment transaction does not belong to the authenticated tenant.',
      );
    }

    return await masterApiRequest({
      method: 'GET',
      url: `/cash-installments/${transactionGuid}/balance`,
    });
  }

  static async getMonthlyUsage(
    globalLicenseGuid: string,
    params: unknown,
  ): Promise<TenantApiResult> {
    return await masterApiRequest({
      method: 'GET',
      url: `/activity-monitoring/licenses/${globalLicenseGuid}/monthly-usage`,
      params,
    });
  }

  static async getMonthlyPreview(
    globalLicenseGuid: string,
    params: unknown,
  ): Promise<TenantApiResult> {
    return await masterApiRequest({
      method: 'GET',
      url: `/license-admin/licenses/${globalLicenseGuid}/monthly-preview`,
      params,
    });
  }

  static async getLicenseAccess(
    tenantGuid: string,
    globalLicenseGuid: string,
    params: Record<string, unknown>,
  ): Promise<TenantApiResult> {
    return await masterApiRequest({
      method: 'GET',
      url: `/license-admin/licenses/${globalLicenseGuid}/access`,
      params: {
        ...params,
        tenant_guid: tenantGuid,
      },
    });
  }

  static async getLicenseEvents(
    tenantGuid: string,
    globalLicenseGuid: string,
    params: Record<string, unknown>,
  ): Promise<TenantApiResult> {
    return await masterApiRequest({
      method: 'GET',
      url: `/license-admin/licenses/${globalLicenseGuid}/events`,
      params: {
        ...params,
        tenant_guid: tenantGuid,
      },
    });
  }
}
