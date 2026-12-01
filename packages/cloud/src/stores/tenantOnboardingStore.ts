import {defineStore} from 'pinia'
import {computed, ref} from 'vue'
import {
    tenantOnboardingService,
    TenantOnboardingError,
    type OnboardingEstimateView,
    type OnboardingGuid,
    type OnboardingPaymentAttemptView,
    type OnboardingPaymentInitiatePayload,
    type OnboardingPaymentMethod,
    type OnboardingStatusView,
} from '@/service/TenantOnboardingService'

const messageFromError = (error: unknown) => error instanceof Error ? error.message : 'Une erreur inattendue est survenue.'

const contextKey = 'toke.onboarding'
const providerRefreshInterval = 60_000

function tokenExpiry(token: string) {
    try {
        const claims = JSON.parse(atob(token.split('.')[0].replace(/-/g, '+').replace(/_/g, '/')))
        // Used for local cleanup only. The server verifies the signed token.
        if (claims.purpose === 'TENANT_ONBOARDING' && Number.isSafeInteger(claims.exp)) {
            return claims.exp * 1000
        }
    } catch {
        return 0
    }
    return 0
}

export const isFailedPaymentAttempt = (attempt: OnboardingPaymentAttemptView) =>
    ['FAILED', 'CANCELLED'].includes(String(attempt.status).toUpperCase()) &&
    !attempt.reconciliationRequired && attempt.financialSettlement !== 'RECONCILIATION_REQUIRED'

export const useTenantOnboardingStore = defineStore('tenantOnboarding', () => {
    const token = ref<string | null>(null)
    const status = ref<OnboardingStatusView | null>(null)
    const paymentMethods = ref<OnboardingPaymentMethod[]>([])
    const estimate = ref<OnboardingEstimateView | null>(null)
    const loadingStatus = ref(false)
    const loadingPaymentMethods = ref(false)
    const estimating = ref(false)
    const subscribing = ref(false)
    const resending = ref(false)
    const paymentAttempts = ref<OnboardingPaymentAttemptView[]>([])
    const loadingPaymentAttempts = ref(false)
    const verifiedTransaction = ref<OnboardingGuid | null>(null)
    const paymentIntent = ref<OnboardingPaymentInitiatePayload | null>(null)
    const lastProviderRefresh = new Map<string, number>()
    let expiryTimer: number | undefined
    const initiatingPayment = ref(false)
    const refreshingPaymentAttempt = ref(false)
    const error = ref<string | null>(null)
    const tokenInvalidOrExpired = ref(false)
    const resendSuccess = ref(false)
    let estimateRequestId = 0

    const hasToken = computed(() => Boolean(token.value))

    function saveContext(intent: OnboardingPaymentInitiatePayload | null) {
        try {
            window.sessionStorage.setItem(contextKey, JSON.stringify({token: token.value, intent}))
            return true
        } catch {
            return false
        }
    }

    function bootstrapTokenFromFragment() {
        const fragmentToken = new URLSearchParams(window.location.hash.slice(1)).get('token')?.trim()
        if (fragmentToken) {
            window.history.replaceState(window.history.state, document.title, `${window.location.pathname}${window.location.search}`)
        }
        let saved: { token: string; intent: OnboardingPaymentInitiatePayload | null } | null = null
        try {
            saved = JSON.parse(window.sessionStorage.getItem(contextKey) ?? 'null')
        } catch {
            // Storage may be unavailable.
        }
        const candidate = fragmentToken || saved?.token
        const expiry = typeof candidate === 'string' ? tokenExpiry(candidate) : 0
        status.value = null
        clearPaymentAttempts()
        tokenInvalidOrExpired.value = expiry <= Date.now()
        if (!candidate || tokenInvalidOrExpired.value || expiry > Date.now() + 86_400_000) {
            clearToken()
            return
        }
        token.value = candidate
        paymentIntent.value = saved?.token === candidate ? saved.intent : null
        saveContext(paymentIntent.value)
        window.clearTimeout(expiryTimer)
        expiryTimer = window.setTimeout(expireToken, expiry - Date.now())
    }

    function clearToken() {
        window.clearTimeout(expiryTimer)
        token.value = null
        paymentIntent.value = null
        clearPaymentAttempts()
        lastProviderRefresh.clear()
        try {
            window.sessionStorage.removeItem(contextKey)
        } catch {
            // The current context has already been cleared in memory.
        }
    }

    function expireToken() {
        tokenInvalidOrExpired.value = true
        clearToken()
    }

    function protectedToken() {
        if (token.value && tokenExpiry(token.value) <= Date.now()) expireToken()
        return token.value
    }

    function invalidateEstimate() {
        estimateRequestId += 1;
        estimate.value = null
    }

    function handleProtectedError(cause: unknown) {
        error.value = messageFromError(cause)
        if (cause instanceof TenantOnboardingError && cause.status === 401) {
            expireToken()
        }
    }

    async function loadStatus() {
        if (loadingStatus.value || paymentRequestPending.value) return
        const requestToken = protectedToken()
        if (!requestToken) return
        loadingStatus.value = true;
        error.value = null;
        tokenInvalidOrExpired.value = false
        try {
            const result = await tenantOnboardingService.getStatus(requestToken)
            if (protectedToken() !== requestToken) return
            status.value = result
            if (result.isReady) clearToken()
        } catch (cause) {
            if (token.value === requestToken) handleProtectedError(cause)
        } finally {
            loadingStatus.value = false
        }
    }

    async function loadPaymentMethods() {
        if (!token.value) return
        loadingPaymentMethods.value = true;
        error.value = null
        try {
            paymentMethods.value = await tenantOnboardingService.getPaymentMethods(token.value)
        } catch (cause) {
            handleProtectedError(cause)
        } finally {
            loadingPaymentMethods.value = false
        }
    }

    async function loadEstimate(requestedSeats: number, paymentMethodGuid: OnboardingGuid) {
        if (!token.value) return false
        const requestId = ++estimateRequestId
        estimating.value = true;
        error.value = null
        try {
            const result = await tenantOnboardingService.estimate(token.value, {
                requested_seats: requestedSeats,
                payment_method_guid: paymentMethodGuid
            })
            if (requestId === estimateRequestId) estimate.value = result
            return requestId === estimateRequestId
        } catch (cause) {
            if (requestId === estimateRequestId) {
                estimate.value = null;
                handleProtectedError(cause)
            }
            return false
        } finally {
            if (requestId === estimateRequestId) estimating.value = false
        }
    }

    async function subscribe(requestedSeats: number, paymentMethodGuid: OnboardingGuid) {
        if (!token.value) return false
        subscribing.value = true;
        error.value = null
        try {
            status.value = await tenantOnboardingService.subscribe(token.value, {
                requested_seats: requestedSeats,
                payment_method_guid: paymentMethodGuid
            })
            estimate.value = null
            if (status.value.isReady) clearToken()
            else await loadStatus()
            return true
        } catch (cause) {
            handleProtectedError(cause)
            // Une réponse perdue ne doit jamais conduire à recréer aveuglément la licence.
            await loadStatus()
            return false
        } finally {
            subscribing.value = false
        }
    }


    const paymentRequestPending = computed(() =>
        loadingPaymentAttempts.value || initiatingPayment.value || refreshingPaymentAttempt.value)

    function attemptsVerified(transactionGuid: OnboardingGuid) {
        return verifiedTransaction.value !== null && String(verifiedTransaction.value) === String(transactionGuid)
    }

    function canSubmitPayment(transactionGuid: OnboardingGuid) {
        const intent = paymentIntent.value
        const payment = status.value?.payments.find((item) => String(item.paymentTransactionGuid) === String(transactionGuid))
        return Boolean(token.value && status.value?.phase === 'PAYMENT_PENDING' && payment &&
            ['PENDING', 'FAILED'].includes(payment.transactionStatus ?? '') &&
            ['PENDING', 'OVERDUE', 'FAILED'].includes(payment.billingStatus ?? '') &&
            attemptsVerified(transactionGuid) && paymentAttempts.value.every(isFailedPaymentAttempt) &&
            (!intent || String(intent.payment_transaction_guid) === String(transactionGuid)) &&
            !paymentRequestPending.value && !loadingStatus.value)
    }

    async function loadPaymentAttempts(transactionGuid: OnboardingGuid) {
        const requestToken = protectedToken()
        if (!requestToken || paymentRequestPending.value || loadingStatus.value) return false
        verifiedTransaction.value = null
        loadingPaymentAttempts.value = true
        try {
            const result = await tenantOnboardingService.getPaymentAttempts(requestToken, transactionGuid)
            if (protectedToken() !== requestToken) return false
            if (String(result.paymentTransactionGuid) !== String(transactionGuid) || result.attempts.some((attempt) =>
                !attempt.guid || String(attempt.paymentTransactionGuid) !== String(transactionGuid) || !attempt.status)) {
                throw new TenantOnboardingError({message: 'La liste des tentatives de paiement est incohérente.'})
            }
            const previous = new Map(paymentAttempts.value.map((attempt) => [String(attempt.guid), attempt]))
            paymentAttempts.value = result.attempts.map((attempt) => {
                const known = previous.get(String(attempt.guid))
                return known && known.status === attempt.status && known.financialSettlement && !attempt.financialSettlement &&
                    !attempt.reconciliationRequired
                    ? {...attempt, financialSettlement: known.financialSettlement, reconciliationRequired: known.reconciliationRequired, noticeCode: known.noticeCode}
                    : attempt
            })
            verifiedTransaction.value = transactionGuid
            error.value = null
            return true
        } catch (cause) {
            if (token.value === requestToken) handleProtectedError(cause)
            return false
        } finally {
            loadingPaymentAttempts.value = false
        }
    }

    async function initiatePayment(transactionGuid: OnboardingGuid, phone: string) {
        const requestToken = protectedToken()
        if (!requestToken || !canSubmitPayment(transactionGuid) || !/^2376\d{8}$/.test(phone)) return null
        const existing = paymentIntent.value
        if (existing && existing.phone_number !== phone) return null
        const payload = existing ?? {
            payment_transaction_guid: transactionGuid,
            phone_number: phone,
            idempotency_key: `PAY_${crypto.randomUUID()}`,
        }
        if (!saveContext(payload)) {
            error.value = 'Le stockage de session est indisponible. La demande de paiement est bloquée.'
            return null
        }
        paymentIntent.value = payload
        verifiedTransaction.value = null
        initiatingPayment.value = true
        error.value = null
        try {
            const attempt = await tenantOnboardingService.initiatePayment(requestToken, payload)
            if (protectedToken() !== requestToken || !attempt.guid || !attempt.status ||
                String(attempt.paymentTransactionGuid) !== String(transactionGuid)) return null
            updateAttempt(attempt)
            if (saveContext(null)) paymentIntent.value = null
            return attempt
        } catch (cause) {
            if (token.value === requestToken) handleProtectedError(cause)
            return null
        } finally {
            initiatingPayment.value = false
        }
    }

    function updateAttempt(attempt: OnboardingPaymentAttemptView) {
        const index = paymentAttempts.value.findIndex((item) => String(item.guid) === String(attempt.guid))
        if (index >= 0) paymentAttempts.value[index] = attempt
        else paymentAttempts.value.unshift(attempt)
    }

    async function refreshPaymentAttempt(transactionGuid: OnboardingGuid, attemptGuid: OnboardingGuid) {
        const requestToken = protectedToken()
        if (!requestToken || !attemptsVerified(transactionGuid) || paymentRequestPending.value || loadingStatus.value) return
        const key = String(attemptGuid)
        if (!paymentAttempts.value.some((attempt) => String(attempt.guid) === key)) return
        if (Date.now() - (lastProviderRefresh.get(key) ?? 0) < providerRefreshInterval) return
        lastProviderRefresh.set(key, Date.now())
        verifiedTransaction.value = null
        refreshingPaymentAttempt.value = true
        try {
            const attempt = await tenantOnboardingService.refreshPaymentAttempt(requestToken, attemptGuid)
            if (protectedToken() !== requestToken || String(attempt.guid) !== key || !attempt.status ||
                String(attempt.paymentTransactionGuid) !== String(transactionGuid)) return
            updateAttempt(attempt)
            verifiedTransaction.value = transactionGuid
            return attempt
        } catch (cause) {
            if (token.value === requestToken) handleProtectedError(cause)
        } finally {
            refreshingPaymentAttempt.value = false
        }
    }

    function clearPaymentAttempts() {
        verifiedTransaction.value = null
        paymentAttempts.value = []
    }

    async function resend(email: string) {
        resending.value = true;
        resendSuccess.value = false;
        error.value = null
        try {
            await tenantOnboardingService.resend(email);
            resendSuccess.value = true;
            return true
        } catch (cause) {
            error.value = messageFromError(cause);
            return false
        } finally {
            resending.value = false
        }
    }

    return {
        token, status, paymentMethods, estimate,
        loadingStatus, loadingPaymentMethods, estimating, subscribing, resending,
        paymentAttempts, loadingPaymentAttempts, initiatingPayment, refreshingPaymentAttempt,
        paymentIntent, paymentRequestPending, attemptsVerified, canSubmitPayment,
        error, tokenInvalidOrExpired, resendSuccess, hasToken,
        bootstrapTokenFromFragment, clearToken, invalidateEstimate,
        loadStatus, loadPaymentMethods, loadEstimate, subscribe,
        loadPaymentAttempts, initiatePayment, refreshPaymentAttempt, clearPaymentAttempts, resend,
    }
})
