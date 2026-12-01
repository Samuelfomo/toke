<template>
  <section class="payment-card">
    <div class="payment-card__head">
      <div>
        <span class="eyebrow">Paiement Mobile Money</span>
        <h2>Réglez votre première licence</h2>
        <p>La demande de paiement sera envoyée au numéro que vous confirmez ci-dessous. Aucun code secret ou PIN ne vous
          sera demandé dans Toké.</p>
      </div>
      <div class="amount-box">
        <span>Montant à régler</span>
        <strong>{{ formatMoney(payment.amountToPayLocal ?? payment.invoiceAmountLocal, payment.currencyCode) }}</strong>
      </div>
    </div>

    <div v-if="payment.periodStart || payment.periodEnd" class="period-row">
      <div><span>Période</span><strong>{{ formatPeriod(payment.periodStart, payment.periodEnd) }}</strong></div>
      <div v-if="payment.paymentDueDate"><span>Échéance</span><strong>{{ formatDate(payment.paymentDueDate) }}</strong>
      </div>
    </div>

    <div v-if="store.loadingPaymentAttempts && !currentAttempt" class="info-state">Vérification de vos tentatives de paiement…</div>

    <template v-else-if="currentAttempt">
      <div class="attempt-state" :class="attemptTone">
        <div class="attempt-state__icon" aria-hidden="true">{{ attemptIcon }}</div>
        <div>
          <strong>{{ attemptTitle }}</strong>
          <p>{{ attemptMessage }}</p>
          <small v-if="currentAttempt.phoneMasked">Numéro : {{ currentAttempt.phoneMasked }}</small>
        </div>
      </div>

      <div v-if="canStartNewAttempt" class="retry-zone">
        <button class="btn btn-secondary" type="button" @click="prepareNewAttempt">Essayer à nouveau</button>
      </div>

      <div v-else-if="needsManualRefresh && attemptsVerified" class="refresh-zone">
        <button class="btn btn-secondary" type="button" :disabled="checking || store.loadingStatus" @click="refreshNow">
          {{ checking ? 'Vérification…' : 'Vérifier maintenant' }}
        </button>
      </div>
    </template>

    <div v-if="!attemptsVerified && !store.loadingPaymentAttempts && !store.initiatingPayment" class="info-state">
      L’état des tentatives reste à vérifier avant de poursuivre.
      <button class="btn btn-secondary" type="button" :disabled="!isOnline || checking || store.loadingStatus" @click="checkAttempts()">
        Vérifier les tentatives
      </button>
    </div>

    <form v-if="canReplay" class="payment-form" @submit.prevent="openPaymentConfirmation">
      <p>Une demande reste à vérifier pour le numéro {{ normalizedPhoneDisplay }}.</p>
      <button class="btn btn-primary btn-large" type="submit" :disabled="!canInitiate">Vérifier et réessayer</button>
    </form>

    <div v-if="!isOnline" class="message message--warning">Connexion interrompue. Votre paiement n’est pas relancé. Le
      suivi reprendra automatiquement dès que la connexion sera disponible.
    </div>

    <form v-if="showPaymentForm" class="payment-form" @submit.prevent="openPaymentConfirmation">
      <label for="payment-phone">Numéro Mobile Money du payeur</label>
      <div class="phone-control">
        <span>+237</span>
        <input
            id="payment-phone"
            v-model="phoneLocal"
            inputmode="numeric"
            autocomplete="tel"
            placeholder="6XX XX XX XX"
            maxlength="12"
            @input="sanitizePhone"
        />
      </div>
      <p class="field-help">Le numéro peut appartenir à la personne qui règle la licence pour l’organisation.</p>

      <label class="confirmation-check">
        <input v-model="phoneConfirmed" type="checkbox"/>
        <span>Je confirme que ce numéro est correct et autorisé à recevoir la demande de paiement.</span>
      </label>

      <div class="payment-summary-line">
        <span>Numéro confirmé</span>
        <strong>{{ normalizedPhoneDisplay }}</strong>
      </div>

      <button class="btn btn-primary btn-large" type="submit" :disabled="!canInitiate || store.initiatingPayment">
        {{ store.initiatingPayment ? 'Envoi de la demande…' : 'Continuer' }}
      </button>
      <p class="security-note">Après l’envoi, validez la demande directement sur votre téléphone. Ne fermez pas la page
        tant que l’état du paiement n’est pas clarifié.</p>
    </form>

    <PaymentConfirmationDialog
        v-if="confirmingPayment"
        :amount="payment.amountToPayLocal ?? payment.invoiceAmountLocal"
        :currency="payment.currencyCode"
        :phone="normalizedPhoneDisplay"
        :submitting="store.initiatingPayment"
        @cancel="confirmingPayment = false"
        @confirm="confirmAndSubmitPayment"
    />

    <p v-if="customerMessage" class="message message--warning" role="status" aria-live="polite">{{
        customerMessage
      }}</p>
  </section>
</template>

<script setup lang="ts">
import {computed, onBeforeUnmount, onMounted, ref, watch} from 'vue'
import {isFailedPaymentAttempt, useTenantOnboardingStore} from '@/stores/tenantOnboardingStore'
import type {OnboardingPaymentView} from '@/service/TenantOnboardingService'
import PaymentConfirmationDialog from './PaymentConfirmationDialog.vue'

const props = defineProps<{ payment: OnboardingPaymentView }>()
const store = useTenantOnboardingStore()
const phoneLocal = ref('')
const phoneConfirmed = ref(false)
const customerMessage = ref('')
const confirmingPayment = ref(false)
const isOnline = ref(navigator.onLine)
const checking = ref(false)
const visible = ref(!document.hidden)
const retryRequested = ref(false)
let mounted = false
let pollTimer: number | undefined
let nextProviderCheck = Date.now() + 60_000
const transactionGuid = computed(() => props.payment.paymentTransactionGuid)
const attemptsVerified = computed(() => transactionGuid.value != null && store.attemptsVerified(transactionGuid.value))
const transactionAttempts = computed(() => store.paymentAttempts.filter((attempt) =>
    String(attempt.paymentTransactionGuid) === String(transactionGuid.value)))
const currentAttempt = computed(() => transactionAttempts.value.find((attempt) => !isFailedPaymentAttempt(attempt))
    ?? transactionAttempts.value[0] ?? null)
const attemptStatus = computed(() => String(currentAttempt.value?.status || '').toUpperCase())
const terminalFailure = computed(() => Boolean(currentAttempt.value && isFailedPaymentAttempt(currentAttempt.value)))
const providerCompleted = computed(() => attemptStatus.value === 'COMPLETED')
const settlement = computed(() => currentAttempt.value?.financialSettlement)
const testPayment = computed(() => settlement.value === 'TEST_NOT_SETTLED')
const reconciliation = computed(() => currentAttempt.value?.reconciliationRequired || settlement.value === 'RECONCILIATION_REQUIRED')
const missingSettlement = computed(() => providerCompleted.value && (!settlement.value || settlement.value === 'CHECK_TENANT_STATUS'))
const providerPending = computed(() => ['CREATED', 'UNKNOWN', 'PENDING', 'PROCESSING'].includes(attemptStatus.value))
const needsManualRefresh = computed(() => providerPending.value || (providerCompleted.value && !testPayment.value && settlement.value !== 'COMPLETED'))
const canSubmit = computed(() => transactionGuid.value != null && store.canSubmitPayment(transactionGuid.value))
const canReplay = computed(() => canSubmit.value && !!store.paymentIntent)
const canStartNewAttempt = computed(() => canSubmit.value && terminalFailure.value && !store.paymentIntent && !retryRequested.value)
const showPaymentForm = computed(() => attemptsVerified.value && !store.paymentIntent &&
    (!currentAttempt.value || (retryRequested.value && terminalFailure.value)))

const normalizedPhone = computed(() => {
  if (store.paymentIntent) return store.paymentIntent.phone_number
  return phoneLocal.value ? `237${phoneLocal.value}` : ''
})
const normalizedPhoneDisplay = computed(() => {
  const phone = normalizedPhone.value
  if (!phone) return '—'
  return `+${phone}`
})
const validPhone = computed(() => /^2376\d{8}$/.test(normalizedPhone.value))
const canInitiate = computed(() => isOnline.value && visible.value && !checking.value && canSubmit.value &&
    (canReplay.value || (showPaymentForm.value && validPhone.value && phoneConfirmed.value)))

const attemptTitle = computed(() => {
  if (testPayment.value) return 'Paiement en mode TEST'
  if (reconciliation.value) return 'Réconciliation nécessaire'
  if (attemptStatus.value === 'PENDING') return 'Demande envoyée'
  if (attemptStatus.value === 'PROCESSING' || attemptStatus.value === 'CREATED') return 'Paiement en cours de traitement'
  if (attemptStatus.value === 'UNKNOWN') return 'Paiement en cours de vérification'
  if (attemptStatus.value === 'COMPLETED') return 'Succès technique du prestataire'
  if (attemptStatus.value === 'FAILED') return 'Paiement non abouti'
  if (attemptStatus.value === 'CANCELLED') return 'Paiement annulé'
  return 'Suivi du paiement'
})
const attemptMessage = computed(() => {
  if (testPayment.value) return 'Le prestataire a simulé un succès. Aucun règlement financier réel n’a eu lieu.'
  if (reconciliation.value) return 'Toké doit rapprocher les informations de cette tentative avant de confirmer le règlement.'
  if (attemptStatus.value === 'PENDING') return 'Validez la demande sur le téléphone du payeur. Nous suivons ensuite son traitement.'
  if (attemptStatus.value === 'PROCESSING' || attemptStatus.value === 'CREATED') return 'Votre demande est en cours de traitement. N’envoyez pas une seconde demande.'
  if (attemptStatus.value === 'UNKNOWN') return 'Le résultat n’est pas encore confirmé. Pour éviter un double débit, aucune nouvelle demande ne sera envoyée.'
  if (providerCompleted.value) {
    if (settlement.value === 'COMPLETED') return 'Le règlement financier est confirmé. L’activation dépend de l’état de votre espace.'
    if (settlement.value === 'DISABLED') return 'Le règlement automatique est désactivé. Le règlement de la facture reste à confirmer.'
    return 'Règlement financier en attente de confirmation.'
  }
  if (attemptStatus.value === 'FAILED') return 'Aucun règlement n’a été confirmé pour cette tentative. Vous pouvez essayer à nouveau.'
  if (attemptStatus.value === 'CANCELLED') return 'Cette tentative a été annulée. Vous pouvez lancer une nouvelle demande.'
  return 'Nous vérifions l’état de votre paiement.'
})
const attemptTone = computed(() => ({
  'attempt-state--success': settlement.value === 'COMPLETED' && !reconciliation.value,
  'attempt-state--danger': terminalFailure.value,
  'attempt-state--waiting': settlement.value !== 'COMPLETED' && !terminalFailure.value,
}))
const attemptIcon = computed(() => settlement.value === 'COMPLETED' && !reconciliation.value ? '✓' : terminalFailure.value ? '!' : '…')

function sanitizePhone() {
  phoneConfirmed.value = false
  const digits = phoneLocal.value.replace(/\D/g, '')
  phoneLocal.value = digits.startsWith('237') ? digits.slice(3, 12) : digits.slice(0, 9)
}

function formatMoney(value: string | number | null | undefined, currency?: string | null) {
  if (value == null || value === '') return '—'
  const n = Number(value)
  if (!Number.isFinite(n)) return `${value}${currency ? ` ${currency}` : ''}`
  try {
    if (currency && /^[A-Z]{3}$/.test(currency)) return new Intl.NumberFormat('fr-FR', {
      style: 'currency',
      currency,
      maximumFractionDigits: 2
    }).format(n)
  } catch {
  }
  return `${new Intl.NumberFormat('fr-FR', {maximumFractionDigits: 2}).format(n)}${currency ? ` ${currency}` : ''}`
}

function formatDate(value: string | null) {
  if (!value) return '—'
  const d = new Date(value)
  return Number.isNaN(d.getTime()) ? value : new Intl.DateTimeFormat('fr-FR', {dateStyle: 'medium'}).format(d)
}

function formatPeriod(start: string | null, end: string | null) {
  return `${formatDate(start)} — ${formatDate(end)}`
}

function openPaymentConfirmation() {
  if (canInitiate.value) confirmingPayment.value = true
}

async function confirmAndSubmitPayment() {
  const guid = transactionGuid.value
  const phone = normalizedPhone.value
  if (!canInitiate.value || guid == null) return
  confirmingPayment.value = false
  customerMessage.value = ''
  stopPolling()
  checking.value = true
  try {
    if (!await store.loadPaymentAttempts(guid) || !canCheck() || !store.canSubmitPayment(guid)) return
    if (currentAttempt.value && !retryRequested.value && !store.paymentIntent) return
    const attempt = await store.initiatePayment(guid, phone)
    retryRequested.value = false
    phoneConfirmed.value = false
    if (!attempt) {
      customerMessage.value = store.paymentIntent
        ? 'Le résultat de la demande reste à confirmer. Seule cette même demande pourra être rejouée.'
        : store.error ?? 'La demande de paiement est indisponible.'
    }
  } finally {
    checking.value = false
    schedulePolling()
  }
}

function prepareNewAttempt() {
  if (!canStartNewAttempt.value) return
  retryRequested.value = true
  phoneConfirmed.value = false
  customerMessage.value = ''
}

function canCheck() {
  return mounted && store.hasToken && isOnline.value && !document.hidden
}

function stopPolling() {
  window.clearTimeout(pollTimer)
  pollTimer = undefined
}

function schedulePolling() {
  stopPolling()
  if (!canCheck() || checking.value || transactionGuid.value == null) return
  if (attemptsVerified.value && !providerPending.value && !missingSettlement.value) return
  pollTimer = window.setTimeout(() => void checkAttempts(), 15_000)
}

async function checkAttempts(manual = false) {
  const guid = transactionGuid.value
  if (!canCheck() || checking.value || guid == null) return
  if (store.loadingStatus || store.paymentRequestPending) {
    schedulePolling()
    return
  }
  stopPolling()
  checking.value = true
  try {
    if (!await store.loadPaymentAttempts(guid) || !canCheck()) return
    const attemptGuid = currentAttempt.value?.guid
    if (attemptGuid != null && (missingSettlement.value || manual || (providerPending.value && Date.now() >= nextProviderCheck))) {
      nextProviderCheck = Date.now() + 60_000
      await store.refreshPaymentAttempt(guid, attemptGuid)
    }
  } finally {
    checking.value = false
    schedulePolling()
  }
}

function refreshNow() {
  void checkAttempts(true)
}

function resumePolling() {
  visible.value = !document.hidden
  if (!visible.value) {
    confirmingPayment.value = false
    stopPolling()
  } else if (!attemptsVerified.value || providerPending.value || missingSettlement.value) {
    void checkAttempts()
  }
}

function handleOnline() {
  isOnline.value = true
  resumePolling()
}

function handleOffline() {
  isOnline.value = false
  confirmingPayment.value = false
  stopPolling()
}

watch(() => store.hasToken, schedulePolling)
onMounted(() => {
  mounted = true
  window.addEventListener('online', handleOnline)
  window.addEventListener('offline', handleOffline)
  document.addEventListener('visibilitychange', resumePolling)
  void checkAttempts()
})
onBeforeUnmount(() => {
  mounted = false
  window.removeEventListener('online', handleOnline)
  window.removeEventListener('offline', handleOffline)
  document.removeEventListener('visibilitychange', resumePolling)
  stopPolling()
})
</script>

<style scoped>
.payment-card {
  padding: 26px;
  border: 1px solid #dfe6ee;
  border-radius: 18px;
  background: #fff;
  box-shadow: 0 10px 30px rgba(27, 55, 90, .06);
}

.payment-card__head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 28px;
}

.payment-card h2 {
  margin: 5px 0 8px;
  color: #17202a;
  font-size: 22px;
}

.payment-card p {
  color: #687789;
  line-height: 1.55;
}

.eyebrow {
  color: #004aad;
  font-size: 11px;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: .08em;
}

.amount-box {
  min-width: 190px;
  padding: 14px 16px;
  border-radius: 14px;
  background: #003478;
  color: #fff;
  text-align: right;
}

.amount-box span {
  display: block;
  color: rgba(255, 255, 255, .72);
  font-size: 11px;
}

.amount-box strong {
  display: block;
  margin-top: 4px;
  font-size: 21px;
}

.period-row {
  margin-top: 18px;
  padding: 14px 16px;
  display: flex;
  justify-content: space-between;
  gap: 20px;
  border: 1px solid #e4e9ef;
  border-radius: 13px;
  background: #f8fafc;
}

.period-row span {
  display: block;
  color: #7c8794;
  font-size: 11px;
}

.period-row strong {
  display: block;
  margin-top: 3px;
  color: #344152;
  font-size: 13px;
}

.info-state {
  margin-top: 20px;
  padding: 18px;
  border-radius: 13px;
  background: #f5f7fa;
  color: #687789;
}

.attempt-state {
  margin-top: 20px;
  padding: 18px;
  display: flex;
  gap: 14px;
  border: 1px solid;
  border-radius: 15px;
}

.attempt-state__icon {
  width: 38px;
  height: 38px;
  flex: 0 0 auto;
  display: grid;
  place-items: center;
  border-radius: 50%;
  font-weight: 900;
}

.attempt-state strong {
  display: block;
  color: #263548;
  font-size: 14px;
}

.attempt-state p {
  margin-top: 5px;
  font-size: 12px;
}

.attempt-state small {
  display: block;
  margin-top: 6px;
  color: #7a8797;
  font-size: 11px;
}

.attempt-state--waiting {
  border-color: #f0d49c;
  background: #fffaf0;
}

.attempt-state--waiting .attempt-state__icon {
  background: #ffedc8;
  color: #996000;
}

.attempt-state--success {
  border-color: #b8dfc0;
  background: #f3fbf5;
}

.attempt-state--success .attempt-state__icon {
  background: #daf1df;
  color: #17642a;
}

.attempt-state--danger {
  border-color: #efc1c6;
  background: #fff6f7;
}

.attempt-state--danger .attempt-state__icon {
  background: #f7dfe2;
  color: #a61f2d;
}

.retry-zone, .refresh-zone {
  margin-top: 12px;
  display: flex;
  justify-content: flex-end;
}

.payment-form {
  margin-top: 22px;
  padding-top: 22px;
  border-top: 1px solid #edf0f4;
}

.payment-form > label:first-child {
  display: block;
  color: #344152;
  font-size: 13px;
  font-weight: 800;
}

.phone-control {
  margin-top: 9px;
  display: flex;
  align-items: center;
  overflow: hidden;
  border: 1px solid #cdd6e0;
  border-radius: 12px;
}

.phone-control > span {
  align-self: stretch;
  padding: 0 14px;
  display: grid;
  place-items: center;
  background: #f4f7fa;
  color: #344152;
  font-weight: 800;
  border-right: 1px solid #dce3eb;
}

.phone-control input {
  min-height: 50px;
  flex: 1;
  padding: 0 14px;
  border: 0;
  outline: 0;
  font: inherit;
  font-size: 16px;
}

.field-help {
  margin-top: 7px;
  font-size: 11px;
}

.confirmation-check {
  margin-top: 18px;
  display: flex;
  align-items: flex-start;
  gap: 10px;
  color: #48576a;
  font-size: 12px;
  line-height: 1.5;
  cursor: pointer;
}

.confirmation-check input {
  margin-top: 3px;
  accent-color: #004aad;
}

.payment-summary-line {
  margin: 15px 0;
  padding: 13px 15px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 15px;
  border-radius: 11px;
  background: #f5f9ff;
}

.payment-summary-line span {
  color: #6a7788;
  font-size: 11px;
}

.payment-summary-line strong {
  color: #003478;
  font-size: 14px;
}

.security-note {
  margin-top: 10px;
  font-size: 11px;
}

.btn {
  min-height: 42px;
  padding: 0 16px;
  border-radius: 10px;
  border: 1px solid transparent;
  font: inherit;
  font-size: 13px;
  font-weight: 800;
  cursor: pointer;
}

.btn:disabled {
  opacity: .55;
  cursor: not-allowed;
}

.btn-primary {
  background: #004aad;
  color: #fff;
}

.btn-secondary {
  background: #fff;
  color: #004aad;
  border-color: #b9cbe1;
}

.btn-large {
  width: 100%;
  min-height: 50px;
}

.message {
  margin-top: 14px;
  padding: 12px 14px;
  border-radius: 11px;
  font-size: 12px;
  line-height: 1.5;
}

.message--warning {
  border: 1px solid #efd39c;
  background: #fffaf0;
  color: #8a500d;
}

@media (max-width: 720px) {
  .payment-card {
    padding: 20px;
  }

  .payment-card__head {
    display: grid;
  }

  .amount-box {
    width: 100%;
    text-align: left;
  }

  .period-row {
    display: grid;
  }
}
</style>
