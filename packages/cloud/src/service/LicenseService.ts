import { apiRequest } from '@/tools/Fetch.Client'

export type BillingMode = 'PREPAID' | 'POSTPAID' | string
export type LicenseStatus = 'PENDING_PAYMENT' | 'ACTIVE' | 'EXPIRED' | 'CANCELLED' | string

export interface LicenseAccessDecision {
  allowed: boolean
  basis?: string | null
  access_until?: string | null
}

export interface LicensePaymentSummary {
  payment_transaction_guid?: string | number
  billing_cycle_guid?: string | number
  period_start?: string | null
  period_end?: string | null
  payment_due_date?: string | null
  transaction_status?: string | null
  billing_status?: string | null
  currency_code?: string | null
  invoice_amount_local?: string | number | null
  received_local?: string | number | null
  amount_to_pay_local?: string | number | null
  payment_method?: unknown
  payment_reference?: string | null
  can_confirm_cash?: boolean
}

export interface TenantLicenseStatusItem {
  license_guid: string | number
  license_type?: string | null
  license_status: LicenseStatus
  billing_mode?: BillingMode | null
  period_start?: string | null
  period_end?: string | null
  next_renewal_date?: string | null
  minimum_seats?: number | null
  paid_seats?: number | null
  total_seats_purchased?: number | null
  access?: LicenseAccessDecision | null
  payments?: LicensePaymentSummary[]
}

export interface TenantLicenseStatusData {
  tenant_guid: string | number
  name?: string | null
  tenant_status?: string | boolean | null
  licenses: TenantLicenseStatusItem[]
}

export interface TenantLicenseStatusResponse {
  success: boolean
  data: TenantLicenseStatusData
}

export interface EmployeeGlobalLicenseSummary {
  guid?: string | number
  license_type?: string | null
  billing_cycle_months?: number | null
  minimum_seats?: number | null
  period_start?: string | null
  period_end?: string | null
  next_renewal_date?: string | null
  total_seats_purchased?: number | null
  license_status?: LicenseStatus | null
  tenant?: string | number | null
}

export interface EmployeeLicenseData {
  guid: string | number
  employee: string
  employee_code?: string | null
  activation_date?: string | null
  deactivation_date?: string | null
  last_activity_date?: string | null
  contractual_status?: string | null
  declared_long_leave?: boolean | null
  long_leave_declared_by?: string | null
  long_leave_declared_at?: string | null
  long_leave_type?: string | null
  long_leave_reason?: string | null
  computed_billing_status?: string | null
  grace_period_start?: string | null
  grace_period_end?: string | null
  global_license?: EmployeeGlobalLicenseSummary | string | number | null
}

export interface EmployeeLicenseResponse {
  success: boolean
  data: EmployeeLicenseData
}

export interface EmployeeLicenseListData {
  items: EmployeeLicenseData[]
  pagination?: { offset?: number; limit?: number; count?: number }
  count?: number
}

export interface EmployeeLicenseListResponse {
  success: boolean
  data: EmployeeLicenseListData
}


export interface RenewalPreviewData {
  license_guid?: string | number
  period_start?: string | null
  period_end?: string | null
  billing_cycle_months?: number | null
  minimum_seats?: number | null
  billable_employees?: number | null
  suggested_seats?: number | null
  requested_seats?: number | null
  suggested_seats_provisional?: boolean | null
  allowed_billing_cycle_months?: number[] | null
  data_completeness?: string | null
  reference_period_closed?: boolean | null
  warning?: string | null
  maximum_seats?: number | null
  payment_due_date?: string | null
  grace_days?: number | null
  reference_period_start?: string | null
  reference_period_end?: string | null
  billed_seats?: number | null
  employee_status_counts?: {
    BILLABLE?: number
    NON_BILLABLE?: number
    TERMINATED?: number
    [key: string]: number | undefined
  } | null
  unit_price_usd?: string | number | null
  subtotal_usd?: string | number | null
  subtotal_local?: string | number | null
  tax_amount_usd?: string | number | null
  tax_amount_local?: string | number | null
  total_amount_usd?: string | number | null
  total_amount_local?: string | number | null
  amount_to_pay_local?: string | number | null
  currency_code?: string | null
  billing_currency_code?: string | null
  exchange_rate_used?: string | number | null
  tax_rules_applied?: unknown[] | null
  legacy_undated_leaves?: number | null
  reconciliation_required?: boolean | null
  is_estimate?: boolean | null
  taxes_included?: boolean | null
  calendar_timezone?: string | null
  can_prepare?: boolean | null
  reason?: string | null
  [key: string]: unknown
}

export interface RenewalPreviewResponse {
  success: boolean
  data: RenewalPreviewData
}

export interface RenewalProjectionEmployee {
  employee_guid?: string | null
  name?: string | null
  employee_code?: string | null
  team_names?: string[]
  department?: string | null
  contractual_status?: string | null
  billing_status?: string | null
  activity?: { active_days?: number | null; last_activity?: string | null } | null
  activity_status?: string | null
  inclusion_reason?: string | null
}

export interface RenewalProjectionData {
  generated_at?: string | null
  reference?: string | null
  business_reference?: string | null
  issuer?: { legal_name?: string | null; address?: string | null; phone?: string | null; email?: string | null; website?: string | null; registration_number?: string | null; tax_number?: string | null }
  organization?: { name?: string | null; short_name?: string | null; registration_number?: string | null; country_code?: string | null; timezone?: string | null; billing_address?: unknown; billing_email?: string | null; billing_phone?: string | null; tax_number?: string | null }
  scope?: { role?: string; type?: string; team_financial_allocation?: string }
  offer?: string | null
  renewal_duration_months?: number | null
  current_period?: { start?: string | null; end?: string | null }
  next_period?: { start?: string | null; end?: string | null }
  reference_period?: { start?: string | null; end?: string | null; closed?: boolean; completeness?: string; provisional?: boolean }
  capacity?: { minimum_seats?: number | null; paid_seats?: number | null; proposed_seats?: number | null; suggested_seats?: number | null; active_employees_observed?: number | null } | null
  financial?: { currency?: string | null; unit_price_usd?: string | number | null; unit_price_local?: string | number | null; subtotal_usd?: string | number | null; subtotal_local?: string | number | null; tax_amount_usd?: string | number | null; tax_amount_local?: string | number | null; total_amount_usd?: string | number | null; total_amount_local?: string | number | null; taxes?: unknown[]; local_rounding?: { policy?: string; delta_cents?: string; calculated_total_local?: string; payable_total_local?: string } | null; payment_due_date?: string | null; grace_days?: number | null; reconciliation_required?: boolean; estimate?: boolean; available_payment_methods?: Array<{ code?: string; name?: string; method_type?: string }> } | null
  employees?: RenewalProjectionEmployee[]
  unmatched_historical_activity?: Array<{ employee_guid?: string | null; employee_license_guid?: string | null; employee_code?: string | null; active_days?: number | null }>
  identity_mapping_complete?: boolean
  warnings?: string[]
  data_completeness?: string
  provisional?: boolean
}

export interface RenewalProjectionResponse { success: boolean; data: RenewalProjectionData }

export interface RenewalPreparePayload {
  payment_method_guid: string | number
  idempotency_key: string
  billing_cycle_months: number
  requested_seats: number
}

export interface RenewalPrepareData {
  billing_cycle_guid?: string | number
  payment_transaction_guid?: string | number
  replayed?: boolean
  period_start?: string | null
  period_end?: string | null
  payment_method_guid?: string | number | null
  snapshot?: {
    currency?: string | null
    amounts?: {
      baseUsd?: string | number | null
      baseLocal?: string | number | null
      taxUsd?: string | number | null
      taxLocal?: string | number | null
      totalUsd?: string | number | null
      totalLocal?: string | number | null
    } | null
    [key: string]: unknown
  } | null
  [key: string]: unknown
}

export interface RenewalPrepareResponse {
  success: boolean
  data?: RenewalPrepareData
  message?: string
}

export interface PaymentMethodData {
  guid: string | number
  code?: string | null
  name?: string | null
  method_type?: string | null
  supported_currencies?: string[] | string | null
  active?: boolean | null
  processing_fee_rate?: string | number | null
  min_amount_usd?: string | number | null
  max_amount_usd?: string | number | null
}

export interface ActivePaymentMethodsResponse {
  success: boolean
  data?: {
    payment_methods?: {
      active_status?: boolean
      pagination?: { offset?: number; limit?: number; count?: number }
      items?: PaymentMethodData[]
    }
  }
}

export default class LicenseService {
  /**
   * Vue customer de l'état licence du tenant.
   *
   * IMPORTANT : ce endpoint doit être projeté/scopé côté BFF selon l'utilisateur authentifié.
   * Le frontend ne doit jamais être utilisé comme frontière de sécurité pour masquer
   * des paiements ou licences auxquels l'utilisateur n'a pas droit.
   */
  static async getTenantLicenseStatus(
    tenantGuid: string | number,
  ): Promise<TenantLicenseStatusResponse> {
    return apiRequest<TenantLicenseStatusResponse>({
      path: `/tenant/${encodeURIComponent(String(tenantGuid))}/license-status`,
      method: 'GET',
    })
  }

  /**
   * Licence individuelle d'un collaborateur.
   *
   * Le frontend n'affiche volontairement que les informations personnelles utiles.
   * Le BFF/API doit vérifier que l'utilisateur authentifié a le droit de consulter
   * l'employeeGuid demandé et ne doit pas s'appuyer sur le masquage Vue comme sécurité.
   */
  static async getEmployeeLicense(
    employeeGuid: string | number,
  ): Promise<EmployeeLicenseResponse> {
    return apiRequest<EmployeeLicenseResponse>({
      path: `/employee-license/employee/${encodeURIComponent(String(employeeGuid))}`,
      method: 'GET',
    })
  }

  /**
   * Licences individuelles rattachées à une licence globale.
   * Réservé au parcours organisation RH/Admin côté customer/BFF.
   * Le backend doit vérifier que la licence globale appartient bien au tenant
   * authentifié et que l'acteur possède le droit organisationnel requis.
   */
  static async getOrganizationEmployeeLicenses(
    globalLicenseGuid: string | number,
    offset = 0,
    limit = 50,
  ): Promise<EmployeeLicenseListResponse> {
    const params = new URLSearchParams({
      offset: String(offset),
      limit: String(limit),
    })

    return apiRequest<EmployeeLicenseListResponse>({
      path: `/employee-license/global/${encodeURIComponent(String(globalLicenseGuid))}?${params.toString()}`,
      method: 'GET',
    })
  }

  /** Aperçu serveur du renouvellement PREPAID. Aucun droit n'est accordé par cette lecture. */
  static async getRenewalPreview(
    licenseGuid: string | number,
    choices?: { billing_cycle_months?: number; requested_seats?: number },
  ): Promise<RenewalPreviewResponse> {
    const params = new URLSearchParams()
    if (choices?.billing_cycle_months != null) params.set('billing_cycle_months', String(choices.billing_cycle_months))
    if (choices?.requested_seats != null) params.set('requested_seats', String(choices.requested_seats))
    return apiRequest<RenewalPreviewResponse>({
      path: `/license-renewals/${encodeURIComponent(String(licenseGuid))}/preview${params.size ? `?${params.toString()}` : ''}`,
      method: 'GET',
    })
  }

  static async getRenewalProjection(
    licenseGuid: string | number,
    choices?: { billing_cycle_months?: number; requested_seats?: number; scope?: 'ORGANIZATION' | 'TEAM' },
  ): Promise<RenewalProjectionResponse> {
    const params = new URLSearchParams()
    if (choices?.billing_cycle_months != null) params.set('billing_cycle_months', String(choices.billing_cycle_months))
    if (choices?.requested_seats != null) params.set('requested_seats', String(choices.requested_seats))
    if (choices?.scope) params.set('scope', choices.scope)
    return apiRequest<RenewalProjectionResponse>({
      path: `/license-renewals/${encodeURIComponent(String(licenseGuid))}/projection${params.size ? `?${params.toString()}` : ''}`,
      method: 'GET',
    })
  }

  static async issueRenewalNotice(
    licenseGuid: string | number,
    idempotencyKey: string,
    choices?: { billing_cycle_months?: number; requested_seats?: number },
  ): Promise<{ success: boolean; data: { business_reference: string; snapshot: RenewalProjectionData; issued_at: string } }> {
    return apiRequest({
      path: `/license-renewals/${encodeURIComponent(String(licenseGuid))}/issue`,
      method: 'POST',
      headers: { 'Idempotency-Key': idempotencyKey },
      data: choices ?? {},
    })
  }

  static async getLatestRenewalNotice(
    licenseGuid: string | number,
  ): Promise<{ success: boolean; data: { business_reference: string; snapshot: RenewalProjectionData; issued_at: string } | null }> {
    return apiRequest({
      path: `/license-renewals/${encodeURIComponent(String(licenseGuid))}/notice/latest`,
      method: 'GET',
    })
  }

  /**
   * Prépare un renouvellement PREPAID.
   * L'acteur doit être déduit de la session côté BFF/API et n'est donc pas envoyé
   * librement par le navigateur. La préparation ne vaut pas confirmation de paiement.
   */
  static async prepareRenewal(
    licenseGuid: string | number,
    payload: RenewalPreparePayload,
  ): Promise<RenewalPrepareResponse> {
    return apiRequest<RenewalPrepareResponse>({
      path: `/license-renewals/${encodeURIComponent(String(licenseGuid))}/prepare`,
      method: 'POST',
      data: payload,
    })
  }

  /** Moyens de paiement actifs. Le frontend filtre ensuite par devise annoncée par le tenant. */
  static async getActivePaymentMethods(): Promise<ActivePaymentMethodsResponse> {
    return apiRequest<ActivePaymentMethodsResponse>({
      path: '/payment-method/active/true',
      method: 'GET',
    })
  }

}
