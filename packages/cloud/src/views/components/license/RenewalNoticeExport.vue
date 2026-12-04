<template>
  <section class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6" aria-labelledby="renewal-export-title">
    <div class="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
      <div class="min-w-0">
        <p class="text-xs font-bold uppercase tracking-[0.15em] text-[#004aad]">{{ audience === 'admin' ? 'Émission commerciale' : 'Document de consultation' }}</p>
        <h2 id="renewal-export-title" class="mt-1 text-lg font-bold text-slate-950">
          {{ audience === 'admin' ? 'Avis de renouvellement' : 'État de renouvellement de l’équipe' }}
        </h2>
        <p class="mt-1 max-w-2xl text-sm leading-6 text-slate-600">
          {{ audience === 'admin' ? 'L’émission est contrôlée avant attribution d’une référence stable. Une réimpression conserve les données émises.' : 'État informatif limité au périmètre autorisé, sans montant global.' }}
        </p>
      </div>
      <button type="button" class="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-[#004aad] px-4 py-2.5 text-sm font-bold text-white shadow-sm transition duration-150 hover:-translate-y-px hover:bg-[#003b8c] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#004aad] focus-visible:ring-offset-2 motion-reduce:transform-none motion-reduce:transition-none disabled:cursor-wait disabled:opacity-60" :disabled="loading || !licenseGuid" :aria-busy="loading" @click="exportNotice(false)">
        <IconDownload v-if="!loading" :size="17" aria-hidden="true" />
        <span v-else class="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white motion-reduce:animate-none" aria-hidden="true" />
        {{ loading ? 'Préparation…' : audience === 'admin' ? 'Émettre / réimprimer l’avis' : 'Ouvrir le PDF' }}
      </button>
      <button v-if="audience === 'admin'" type="button" class="inline-flex shrink-0 items-center justify-center rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#004aad] disabled:opacity-60" :disabled="loading || !licenseGuid" @click="exportNotice(true)">Nouvelle version</button>
    </div>
    <p v-if="error" class="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800" role="alert">{{ error }}</p>
    <p v-else-if="reviewMessage" class="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-900" role="status">{{ reviewMessage }}</p>
    <p v-else-if="!licenseGuid" class="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">La référence de licence nécessaire à cette projection n’est pas disponible.</p>
  </section>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import { IconDownload } from '@tabler/icons-vue'
import LicenseService, { type RenewalProjectionData } from '@/service/LicenseService'
import { ApiClientError } from '@/tools/Fetch.Client'
import { generateRenewalNoticePdf } from '@/utils/renewalNoticePdf'

const props = defineProps<{
  licenseGuid?: string | number | null
  audience: 'admin' | 'manager'
  billingCycleMonths?: number | null
  requestedSeats?: number | null
}>()

const loading = ref(false)
const error = ref('')
const reviewMessage = ref('')

async function logoDataUrl(): Promise<string | undefined> {
  try {
    const response = await fetch('/images/toke-main-logo.svg')
    if (!response.ok) return undefined
    const url = URL.createObjectURL(new Blob([await response.text()], { type: 'image/svg+xml' }))
    try {
      const image = new Image()
      image.src = url
      await new Promise<void>((resolve, reject) => { image.onload = () => resolve(); image.onerror = () => reject(new Error('logo')) })
      const canvas = document.createElement('canvas')
      canvas.width = 704
      canvas.height = 275
      const context = canvas.getContext('2d')
      if (!context) return undefined
      context.fillStyle = '#fff'
      context.fillRect(0, 0, canvas.width, canvas.height)
      context.drawImage(image, 0, 0, canvas.width, canvas.height)
      return canvas.toDataURL('image/png')
    } finally { URL.revokeObjectURL(url) }
  } catch { return undefined }
}

function issueKey(licenseGuid: string | number): string {
  const storageKey = `toke-renewal-notice:${licenseGuid}`
  let key = sessionStorage.getItem(storageKey)
  if (!key) {
    key = crypto.randomUUID()
    sessionStorage.setItem(storageKey, key)
  }
  return key
}

async function exportNotice(newVersion: boolean) {
  if (!props.licenseGuid || loading.value) return
  const pdfTab = window.open('about:blank', '_blank')
  if (!pdfTab) {
    error.value = 'Autorisez les fenêtres surgissantes pour ouvrir le PDF dans un nouvel onglet.'
    return
  }
  pdfTab.opener = null
  pdfTab.document.title = 'Préparation du document TOKÉ'
  pdfTab.document.body.textContent = 'Préparation du document de renouvellement…'
  loading.value = true
  error.value = ''
  reviewMessage.value = ''
  try {
    let documentData: RenewalProjectionData | undefined
    let issued = false
    if (props.audience === 'admin' && !newVersion) {
      const latest = await LicenseService.getLatestRenewalNotice(props.licenseGuid)
      if (latest?.data?.snapshot) { documentData = latest.data.snapshot; issued = true }
    }
    if (props.audience === 'admin' && !issued) {
      const key = newVersion ? crypto.randomUUID() : issueKey(props.licenseGuid)
      if (newVersion) sessionStorage.setItem(`toke-renewal-notice:${props.licenseGuid}`, key)
      const response = await LicenseService.issueRenewalNotice(props.licenseGuid, key, {
        billing_cycle_months: props.billingCycleMonths ?? undefined,
        requested_seats: props.requestedSeats ?? undefined,
      })
      if (!response?.success || !response.data?.snapshot) throw new Error('Émission refusée : vérifiez les données commerciales et les réserves affichées par l’administration.')
      documentData = response.data.snapshot
      issued = true
    }
    if (props.audience === 'manager') {
      const response = await LicenseService.getRenewalProjection(props.licenseGuid, { scope: 'TEAM' })
      if (!response?.success || !response.data) throw new Error('Projection serveur indisponible.')
      documentData = response.data
    }
    if (!documentData) throw new Error('Document serveur indisponible.')
    const scope = documentData.scope
    const managerProjection = scope?.role === 'MANAGER' && scope.type === 'TEAM' &&
      documentData.financial == null && documentData.capacity == null
    const adminProjection = scope?.role === 'ADMIN-RH' && scope.type === 'ORGANIZATION'
    if ((props.audience === 'manager' && !managerProjection) || (props.audience === 'admin' && !adminProjection)) {
      throw new Error(props.audience === 'manager'
        ? 'La projection ne confirme pas un périmètre Manager limité à son équipe.'
        : 'La projection ne confirme pas un périmètre Admin-RH pour l’organisation.')
    }
    const generated = generateRenewalNoticePdf(documentData, props.audience, await logoDataUrl(), false, issued)
    const pdf = new Blob([generated.bytes.buffer as ArrayBuffer], { type: 'application/pdf' })
    const pdfUrl = URL.createObjectURL(pdf)
    pdfTab.location.replace(pdfUrl)
    if (!generated.review.readyToSign) reviewMessage.value = `PDF ouvert en brouillon : ${generated.review.blockers.join(' ')}`
    const cleanup = window.setInterval(() => {
      if (!pdfTab.closed) return
      URL.revokeObjectURL(pdfUrl)
      window.clearInterval(cleanup)
    }, 30_000)
  } catch (cause) {
    pdfTab.close()
    const blockers = cause instanceof ApiClientError && Array.isArray((cause.details as any)?.blockers)
      ? (cause.details as any).blockers.join(' ')
      : ''
    error.value = blockers || (cause instanceof Error ? cause.message : 'Impossible de générer le document. Réessayez.')
  } finally { loading.value = false }
}
</script>
