import { computed, ref } from 'vue'
import { defineStore } from 'pinia'

import LicenseService, {
  type EmployeeLicenseData,
  type PaymentMethodData,
  type RenewalPrepareData,
  type RenewalPreviewData,
  type TenantLicenseStatusData,
  type TenantLicenseStatusItem,
} from '@/service/LicenseService'
import { ApiClientError } from '@/tools/Fetch.Client'

export const useLicenseStore = defineStore('license', () => {
  const status = ref<TenantLicenseStatusData | null>(null)
  const myLicense = ref<EmployeeLicenseData | null>(null)
  const teamLicenses = ref<Record<string, EmployeeLicenseData | null>>({})
  const teamLicenseLoading = ref<Record<string, boolean>>({})
  const teamLicenseErrors = ref<Record<string, string | null>>({})
  const organizationLicenses = ref<EmployeeLicenseData[]>([])
  const organizationLicenseCount = ref(0)
  const renewalPreview = ref<RenewalPreviewData | null>(null)
  const paymentMethods = ref<PaymentMethodData[]>([])
  const renewalPrepareResult = ref<RenewalPrepareData | null>(null)
  const renewalPrepareAction = ref<{ licenseGuid: string; paymentMethodGuid: string; months: number; seats: number; idempotencyKey: string } | null>(null)

  const loading = ref(false)
  const myLicenseLoading = ref(false)
  const organizationLicensesLoading = ref(false)
  const renewalPreviewLoading = ref(false)
  const paymentMethodsLoading = ref(false)
  const renewalPrepareLoading = ref(false)

  const error = ref<string | null>(null)
  const errorCode = ref<string | null>(null)
  const myLicenseError = ref<string | null>(null)
  const myLicenseErrorCode = ref<string | null>(null)
  const organizationLicensesError = ref<string | null>(null)
  const organizationLicensesErrorCode = ref<string | null>(null)
  const renewalError = ref<string | null>(null)
  const renewalErrorCode = ref<string | null>(null)
  const renewalPrepareError = ref<string | null>(null)

  const loadedTenantGuid = ref<string | number | null>(null)
  const tenantVersions = new Map<string, number>()
  const employeeVersions = new Map<string, number>()
  let organizationVersion = 0
  const loadedEmployeeGuid = ref<string | number | null>(null)
  const loadedOrganizationLicenseGuid = ref<string | number | null>(null)
  const organizationOffset = ref(0)
  const organizationLimit = ref(50)
  const loadedRenewalLicenseGuid = ref<string | number | null>(null)

  const licenses = computed(() => status.value?.licenses ?? [])
  const primaryLicense = computed<TenantLicenseStatusItem | null>(() => licenses.value[0] ?? null)
  const accessAllowed = computed(() => primaryLicense.value?.access?.allowed === true)

  async function loadTenantLicenseStatus(tenantGuid: string | number, force = false) {
    if (!force && loadedTenantGuid.value === tenantGuid && status.value) return status.value

    const requestVersion = (tenantVersions.get(String(tenantGuid)) ?? 0) + 1
    tenantVersions.set(String(tenantGuid), requestVersion)
    loading.value = true
    error.value = null
    errorCode.value = null

    try {
      const response = await LicenseService.getTenantLicenseStatus(tenantGuid)
      if (tenantVersions.get(String(tenantGuid)) !== requestVersion) return status.value
      status.value = response?.data ?? null
      loadedTenantGuid.value = tenantGuid
      return status.value
    } catch (cause) {
      if (tenantVersions.get(String(tenantGuid)) === requestVersion) { status.value = null; loadedTenantGuid.value = null }
      if (cause instanceof ApiClientError) {
        error.value = cause.message
        errorCode.value = cause.code
      } else {
        error.value = cause instanceof Error ? cause.message : 'Impossible de charger l’état de la licence.'
        errorCode.value = 'request_failed'
      }
      throw cause
    } finally {
      loading.value = false
    }
  }

  async function loadMyLicense(employeeGuid: string | number, force = false) {
    const requestVersion = (employeeVersions.get(`self:${employeeGuid}`) ?? 0) + 1
    employeeVersions.set(`self:${employeeGuid}`, requestVersion)
    if (!force && loadedEmployeeGuid.value === employeeGuid && myLicense.value) return myLicense.value

    myLicenseLoading.value = true
    myLicenseError.value = null
    myLicenseErrorCode.value = null

    try {
      const response = await LicenseService.getEmployeeLicense(employeeGuid)
      if (employeeVersions.get(`self:${employeeGuid}`) !== requestVersion) return myLicense.value
      myLicense.value = response?.data ?? null
      loadedEmployeeGuid.value = employeeGuid
      return myLicense.value
    } catch (cause) {
      myLicense.value = null
      loadedEmployeeGuid.value = null
      if (cause instanceof ApiClientError) {
        myLicenseError.value = cause.message
        myLicenseErrorCode.value = cause.code
      } else {
        myLicenseError.value = cause instanceof Error ? cause.message : 'Impossible de charger votre licence individuelle.'
        myLicenseErrorCode.value = 'request_failed'
      }
      throw cause
    } finally {
      myLicenseLoading.value = false
    }
  }

  async function loadTeamEmployeeLicense(employeeGuid: string | number, force = false) {
    const tenantKey = String(loadedTenantGuid.value ?? 'unknown')
    const key = `${tenantKey}:${employeeGuid}`

    if (teamLicenseLoading.value[key]) return null
    if (!force && Object.prototype.hasOwnProperty.call(teamLicenses.value, key)) {
      return teamLicenses.value[key]
    }

    const requestVersion = (employeeVersions.get(key) ?? 0) + 1
    employeeVersions.set(key, requestVersion)
    teamLicenseLoading.value = {
      ...teamLicenseLoading.value,
      [key]: true,
    }
    teamLicenseErrors.value = {
      ...teamLicenseErrors.value,
      [key]: null,
    }

    try {
      const response = await LicenseService.getEmployeeLicense(employeeGuid)
      const value = response?.data ?? null
      if (employeeVersions.get(key) !== requestVersion) return teamLicenses.value[key] ?? null
      teamLicenses.value = {
        ...teamLicenses.value,
        [key]: value,
      }
      return value
    } catch (cause) {
      if (employeeVersions.get(key) !== requestVersion) return teamLicenses.value[key] ?? null
      if (cause instanceof ApiClientError && cause.status === 404) {
        teamLicenses.value = {
          ...teamLicenses.value,
          [key]: null,
        }
        teamLicenseErrors.value = {
          ...teamLicenseErrors.value,
          [key]: null,
        }
        return null
      }

      const message = cause instanceof ApiClientError
        ? cause.message
        : cause instanceof Error
          ? cause.message
          : 'Impossible de charger la licence de ce collaborateur.'

      teamLicenseErrors.value = {
        ...teamLicenseErrors.value,
        [key]: message,
      }
      throw cause
    } finally {
      teamLicenseLoading.value = {
        ...teamLicenseLoading.value,
        [key]: false,
      }
    }
  }

  function clearTeamLicense(employeeGuid?: string | number) {
    if (employeeGuid === undefined) {
      teamLicenses.value = {}
      employeeVersions.clear()
      teamLicenseLoading.value = {}
      teamLicenseErrors.value = {}
      return
    }

    const tenantKey = String(loadedTenantGuid.value ?? 'unknown')
    const key = `${tenantKey}:${employeeGuid}`
    employeeVersions.set(key, (employeeVersions.get(key) ?? 0) + 1)
    const licensesState = { ...teamLicenses.value }
    const loadingState = { ...teamLicenseLoading.value }
    const errorsState = { ...teamLicenseErrors.value }
    delete licensesState[key]
    delete loadingState[key]
    delete errorsState[key]
    teamLicenses.value = licensesState
    teamLicenseLoading.value = loadingState
    teamLicenseErrors.value = errorsState
  }

  async function loadOrganizationLicenses(
    globalLicenseGuid: string | number,
    options: { offset?: number; limit?: number; force?: boolean } = {},
  ) {
    const tenantKey = String(loadedTenantGuid.value ?? 'unknown')
    const cacheKey = `${tenantKey}:${globalLicenseGuid}`
    const offset = options.offset ?? organizationOffset.value
    const limit = options.limit ?? organizationLimit.value
    const force = options.force ?? false

    if (!force
      && loadedOrganizationLicenseGuid.value === cacheKey
      && organizationOffset.value === offset
      && organizationLimit.value === limit
      && organizationLicenses.value.length > 0) {
      return organizationLicenses.value
    }

    if (organizationLicensesLoading.value) return organizationLicenses.value
    const requestVersion = ++organizationVersion
    organizationLicensesLoading.value = true
    organizationLicensesError.value = null
    organizationLicensesErrorCode.value = null

    try {
      const response = await LicenseService.getOrganizationEmployeeLicenses(globalLicenseGuid, offset, limit)
      if (requestVersion !== organizationVersion) return organizationLicenses.value
      organizationLicenses.value = response?.data?.items ?? []
      organizationLicenseCount.value = response?.data?.count
        ?? response?.data?.pagination?.count
        ?? organizationLicenses.value.length
      loadedOrganizationLicenseGuid.value = cacheKey
      organizationOffset.value = offset
      organizationLimit.value = limit
      return organizationLicenses.value
    } catch (cause) {
      if (requestVersion !== organizationVersion) return organizationLicenses.value
      organizationLicenses.value = []
      organizationLicenseCount.value = 0
      loadedOrganizationLicenseGuid.value = null
      if (cause instanceof ApiClientError) {
        organizationLicensesError.value = cause.message
        organizationLicensesErrorCode.value = cause.code
      } else {
        organizationLicensesError.value = cause instanceof Error
          ? cause.message
          : 'Impossible de charger les licences de l’organisation.'
        organizationLicensesErrorCode.value = 'request_failed'
      }
      throw cause
    } finally {
      organizationLicensesLoading.value = false
    }
  }

  let renewalPreviewSequence = 0
  let renewalPreviewFingerprint = ''
  async function loadRenewalPreview(licenseGuid: string | number, force = false, choices?: { billing_cycle_months?: number; requested_seats?: number }) {
    if (!force && !choices && loadedRenewalLicenseGuid.value === licenseGuid && renewalPreview.value) {
      return renewalPreview.value
    }

    const previewSequence = ++renewalPreviewSequence
    const fingerprint = `${licenseGuid}:${choices?.billing_cycle_months ?? ''}:${choices?.requested_seats ?? ''}`
    renewalPreviewFingerprint = fingerprint
    renewalPreviewLoading.value = true
    renewalError.value = null
    renewalErrorCode.value = null

    try {
      const response = await LicenseService.getRenewalPreview(licenseGuid, choices)
      if (previewSequence !== renewalPreviewSequence || renewalPreviewFingerprint !== fingerprint) return renewalPreview.value
      renewalPreview.value = response?.data ?? null
      loadedRenewalLicenseGuid.value = licenseGuid
      return renewalPreview.value
    } catch (cause) {
      if (previewSequence !== renewalPreviewSequence || renewalPreviewFingerprint !== fingerprint) return renewalPreview.value
      renewalPreview.value = null
      loadedRenewalLicenseGuid.value = null
      renewalError.value = 'Les informations de renouvellement sont momentanément indisponibles.'
      renewalErrorCode.value = cause instanceof ApiClientError ? cause.code : 'request_failed'
      if (import.meta.env.DEV) {
        console.debug('[Toké][Renewal] preview failed', { licenseGuid, cause })
      }
      throw cause
    } finally {
      if (previewSequence === renewalPreviewSequence) renewalPreviewLoading.value = false
    }
  }

  async function loadPaymentMethods(force = false) {
    if (!force && paymentMethods.value.length > 0) return paymentMethods.value
    paymentMethodsLoading.value = true
    renewalError.value = null
    try {
      const response = await LicenseService.getActivePaymentMethods()
      paymentMethods.value = response?.data?.payment_methods?.items ?? []
      return paymentMethods.value
    } catch (cause) {
      renewalError.value = 'Les moyens de paiement sont momentanément indisponibles.'
      renewalErrorCode.value = cause instanceof ApiClientError ? cause.code : 'request_failed'
      if (import.meta.env.DEV) {
        console.debug('[Toké][Renewal] payment methods failed', { cause })
      }
      throw cause
    } finally {
      paymentMethodsLoading.value = false
    }
  }

  function getRenewalIdempotencyKey(licenseGuid: string | number, paymentMethodGuid: string | number, months: number, seats: number): string {
    const license = String(licenseGuid)
    const method = String(paymentMethodGuid)
    const current = renewalPrepareAction.value
    if (current && (current.licenseGuid !== license || current.paymentMethodGuid !== method || current.months !== months || current.seats !== seats)) throw new Error('Une demande de renouvellement précédente reste indéterminée.')
    if (current) {
      return current.idempotencyKey
    }

    const uuid = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(16).slice(2)}`
    const idempotencyKey = `RENEWAL_${uuid}`
    renewalPrepareAction.value = { licenseGuid: license, paymentMethodGuid: method, months, seats, idempotencyKey }
    return idempotencyKey
  }

  async function prepareRenewal(licenseGuid: string | number, paymentMethodGuid: string | number, choices?: { billing_cycle_months: number; requested_seats: number }) {
    // L’écriture est suspendue tant que le BFF ne vérifie pas session et rôle et ne déduit pas actor_user_guid.
    if (!choices) throw new Error('Renewal choices unavailable')
    renewalPrepareLoading.value = true
    renewalPrepareError.value = null

    try {
      const idempotencyKey = getRenewalIdempotencyKey(licenseGuid, paymentMethodGuid, choices.billing_cycle_months, choices.requested_seats)
      const response = await LicenseService.prepareRenewal(licenseGuid, {
        payment_method_guid: paymentMethodGuid,
        idempotency_key: idempotencyKey,
        billing_cycle_months: choices.billing_cycle_months,
        requested_seats: choices.requested_seats,
      })
      renewalPrepareResult.value = response?.data ?? null
      return response
    } catch (cause) {
      renewalPrepareError.value = 'Votre demande de renouvellement n’a pas pu être enregistrée pour le moment.'
      if (import.meta.env.DEV) {
        console.debug('[Toké][Renewal] prepare failed', { licenseGuid, paymentMethodGuid, cause })
      }
      throw cause
    } finally {
      renewalPrepareLoading.value = false
    }
  }

  function resetRenewalPrepareAction() {
    renewalPrepareAction.value = null
    renewalPrepareResult.value = null
    renewalPrepareError.value = null
  }

  function clear() {
    status.value = null
    myLicense.value = null
    clearTeamLicense()
    organizationLicenses.value = []
    organizationLicenseCount.value = 0
    renewalPreview.value = null
    paymentMethods.value = []
    renewalPrepareResult.value = null
    renewalPrepareAction.value = null

    loading.value = false
    myLicenseLoading.value = false
    organizationLicensesLoading.value = false
    renewalPreviewLoading.value = false
    paymentMethodsLoading.value = false
    renewalPrepareLoading.value = false

    error.value = null
    errorCode.value = null
    myLicenseError.value = null
    myLicenseErrorCode.value = null
    organizationLicensesError.value = null
    organizationLicensesErrorCode.value = null
    renewalError.value = null
    renewalErrorCode.value = null
    renewalPrepareError.value = null

    tenantVersions.clear()
    employeeVersions.clear()
    organizationVersion += 1
    loadedTenantGuid.value = null
    loadedEmployeeGuid.value = null
    loadedOrganizationLicenseGuid.value = null
    organizationOffset.value = 0
    organizationLimit.value = 50
    loadedRenewalLicenseGuid.value = null
  }

  return {
    status,
    myLicense,
    teamLicenses,
    teamLicenseLoading,
    teamLicenseErrors,
    organizationLicenses,
    organizationLicenseCount,
    loading,
    myLicenseLoading,
    organizationLicensesLoading,
    error,
    errorCode,
    myLicenseError,
    myLicenseErrorCode,
    organizationLicensesError,
    organizationLicensesErrorCode,
    renewalPreview,
    paymentMethods,
    renewalPrepareResult,
    renewalPreviewLoading,
    paymentMethodsLoading,
    renewalPrepareLoading,
    renewalError,
    renewalErrorCode,
    renewalPrepareError,
    licenses,
    primaryLicense,
    accessAllowed,
    loadTenantLicenseStatus,
    loadMyLicense,
    loadTeamEmployeeLicense,
    clearTeamLicense,
    loadOrganizationLicenses,
    loadRenewalPreview,
    loadPaymentMethods,
    prepareRenewal,
    resetRenewalPrepareAction,
    clear,
  }
})
