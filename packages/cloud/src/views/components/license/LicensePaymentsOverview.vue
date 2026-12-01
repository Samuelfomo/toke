<template>
  <section class="rounded-2xl border border-slate-200 bg-white shadow-sm">
    <div class="flex flex-col gap-3 border-b border-slate-100 px-5 py-5 sm:flex-row sm:items-start sm:justify-between sm:px-6">
      <div>
        <p class="text-xs font-bold uppercase tracking-[0.16em] text-indigo-600">Facturation</p>
        <h2 class="mt-1 text-xl font-bold text-slate-950">Factures et paiements connus</h2>
        <p class="mt-1 max-w-3xl text-sm leading-6 text-slate-500">
          Cette vue reprend uniquement les cycles et paiements retournés par l’état de licence. Elle ne constitue pas encore un historique comptable exhaustif.
        </p>
      </div>
      <span class="inline-flex shrink-0 items-center rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-bold text-slate-600">
        {{ billingModeLabel }}
      </span>
    </div>

    <div class="p-5 sm:p-6">
      <div v-if="!payments.length" class="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50/60 p-4">
        <IconInfoCircle :size="19" class="mt-0.5 shrink-0 text-amber-700" />
        <div>
          <p class="text-sm font-bold text-amber-950">Aucun paiement exploitable retourné</p>
          <p class="mt-1 text-sm leading-6 text-amber-900">
            L’interface n’en déduit ni absence de dette ni absence d’historique. Le serveur doit fournir une vue consolidée pour l’historique complet.
          </p>
        </div>
      </div>

      <div v-else class="space-y-4">
        <div class="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <label class="text-sm font-semibold text-slate-700">Filtrer les paiements
            <select v-model="statusFilter" class="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 sm:w-60">
              <option value="all">Tous les statuts</option><option value="pending">En attente</option><option value="settled">Terminés</option><option value="attention">À vérifier</option>
            </select>
          </label>
          <span class="text-sm text-slate-600">{{ filteredPayments.length }} paiement(s)</span>
        </div>
        <p v-if="!filteredPayments.length" class="rounded-lg bg-slate-50 p-4 text-sm text-slate-700">Aucun paiement ne correspond à ce filtre.</p>
        <div class="rounded-xl border border-indigo-100 bg-indigo-50/50 p-4">
          <div class="flex items-start gap-3">
            <IconReceipt :size="19" class="mt-0.5 shrink-0 text-indigo-700" />
            <div>
              <p class="text-sm font-bold text-indigo-950">Lecture sans recalcul frontend</p>
              <p class="mt-1 text-sm leading-6 text-indigo-900">
                Les montants ci-dessous sont affichés tels que retournés par l’API. Toké Customer ne recalcule pas le prix, les taxes, le reçu ou le solde.
              </p>
            </div>
          </div>
        </div>

        <div v-if="filteredPayments.length" class="overflow-hidden rounded-xl border border-slate-200">
          <div class="hidden overflow-x-auto md:block">
            <table class="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead class="bg-slate-50 text-xs font-bold uppercase tracking-wide text-slate-500">
                <tr>
                  <th class="px-4 py-3">Période</th>
                  <th class="px-4 py-3">Statut</th>
                  <th class="px-4 py-3">Facture</th>
                  <th class="px-4 py-3">Reçu</th>
                  <th class="px-4 py-3">Reste à payer</th>
                  <th class="px-4 py-3">Échéance</th>
                  <th class="px-4 py-3">Référence</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-100 bg-white">
                <tr v-for="(payment, index) in filteredPayments" :key="paymentKey(payment, index)" class="align-top">
                  <td class="whitespace-nowrap px-4 py-4 text-slate-700">
                    <p class="font-semibold text-slate-900">{{ formatDate(payment.period_start) }}</p>
                    <p class="mt-1 text-xs text-slate-500">au {{ formatDate(payment.period_end) }}</p>
                  </td>
                  <td class="px-4 py-4">
                    <span class="inline-flex rounded-full border px-2.5 py-1 text-[11px] font-bold" :class="statusClasses(payment.billing_status)">Facture · {{ statusLabel(payment.billing_status) }}</span>
                    <p class="mt-1 text-xs text-slate-600">Transaction · {{ statusLabel(payment.transaction_status) }}</p>
                  </td>
                  <td class="whitespace-nowrap px-4 py-4 font-semibold text-slate-900">
                    {{ formatMoney(payment.invoice_amount_local, payment.currency_code) }}
                  </td>
                  <td class="whitespace-nowrap px-4 py-4 font-semibold text-emerald-700">
                    {{ formatMoney(payment.received_local, payment.currency_code) }}
                  </td>
                  <td class="whitespace-nowrap px-4 py-4 font-semibold text-amber-700">
                    {{ formatMoney(payment.amount_to_pay_local, payment.currency_code) }}
                  </td>
                  <td class="whitespace-nowrap px-4 py-4 text-slate-700">
                    {{ formatDate(payment.payment_due_date) }}
                  </td>
                  <td class="px-4 py-4">
                    <p class="max-w-[220px] truncate font-mono text-xs text-slate-700" :title="payment.payment_reference || undefined">
                      {{ payment.payment_reference || 'Non disponible' }}
                    </p>
                    <p v-if="payment.payment_transaction_guid" class="mt-1 text-[11px] text-slate-400">
                      Transaction {{ payment.payment_transaction_guid }}
                    </p>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <div class="grid gap-3 p-3 md:hidden">
            <article v-for="(payment, index) in filteredPayments" :key="paymentKey(payment,index)" class="rounded-xl border border-slate-200 p-4">
              <div class="flex justify-between gap-3"><strong>{{ formatDate(payment.period_start) }} – {{ formatDate(payment.period_end) }}</strong><span :class="statusClasses(payment.billing_status)" class="rounded-full border px-2 py-1 text-xs">{{ statusLabel(payment.billing_status) }}</span></div>
              <p class="mt-2 text-xs text-slate-600">Transaction · {{ statusLabel(payment.transaction_status) }}</p>
              <dl class="mt-3 grid grid-cols-2 gap-3 text-sm"><div><dt class="text-slate-500">Facture</dt><dd class="font-semibold">{{ formatMoney(payment.invoice_amount_local,payment.currency_code) }}</dd></div><div><dt class="text-slate-500">Reçu</dt><dd class="font-semibold">{{ formatMoney(payment.received_local,payment.currency_code) }}</dd></div><div><dt class="text-slate-500">Reste</dt><dd class="font-semibold">{{ formatMoney(payment.amount_to_pay_local,payment.currency_code) }}</dd></div><div><dt class="text-slate-500">Échéance</dt><dd>{{ formatDate(payment.payment_due_date) }}</dd></div></dl>
              <p class="mt-3 break-all text-xs text-slate-600">Référence · {{ payment.payment_reference || 'Non disponible' }}</p>
            </article>
          </div>
        </div>

        <p class="text-xs leading-5 text-slate-500">
          Plusieurs transactions peuvent appartenir au même cycle. Cette vue n’additionne donc pas les lignes pour fabriquer un total global et éviter tout double comptage.
        </p>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { IconInfoCircle, IconReceipt } from '@tabler/icons-vue'

import type { BillingMode, LicensePaymentSummary } from '@/service/LicenseService'
import { formatBusinessDate, formatBusinessMoney, paymentStatusLabel, paymentStatusClasses } from '@/utils/licensePresentation'

const props = defineProps<{
  payments?: LicensePaymentSummary[]
  billingMode?: BillingMode | null
}>()

const payments = computed(() => props.payments ?? [])
const statusFilter = ref('all')
const filteredPayments = computed(() => payments.value.filter(payment => {
  const billing = String(payment.billing_status || '').toUpperCase()
  if (statusFilter.value === 'pending') return ['PENDING','OVERDUE','PROCESSING'].includes(billing)
  if (statusFilter.value === 'settled') return billing === 'COMPLETED'
  if (statusFilter.value === 'attention') return ['FAILED','OVERDUE','PARTIAL','PARTIALLY_PAID'].includes(billing)
  return true
}))

const billingModeLabel = computed(() => {
  if (props.billingMode === 'PREPAID') return 'Prépayé'
  if (props.billingMode === 'POSTPAID') return 'Postpayé'
  return props.billingMode || 'Mode non disponible'
})

function formatDate(value?: string | null): string { return formatBusinessDate(value) }
function formatMoney(value?: string | number | null, currency?: string | null): string { return formatBusinessMoney(value, currency) }
function statusLabel(value?: string | null): string { return paymentStatusLabel(value) }
function statusClasses(value?: string | null): string { return paymentStatusClasses(value) }

function paymentKey(payment: LicensePaymentSummary, index: number): string {
  return String(
    payment.payment_transaction_guid
      ?? `${payment.billing_cycle_guid ?? 'cycle'}-${payment.payment_reference ?? index}`,
  )
}
</script>
