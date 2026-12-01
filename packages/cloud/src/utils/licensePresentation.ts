export function formatBusinessDate(value?: string | null, timeZone?: string | null): string {
  if (!value) return 'Non disponible'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'Date invalide'
  try {
    return new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', ...(timeZone ? { timeZone } : { timeZone: 'UTC' }) }).format(date)
  } catch { return 'Date invalide' }
}

export function formatBusinessMoney(value: unknown, currency?: string | null): string {
  if (value === null || value === undefined || value === '') return 'Non disponible'
  const amount = Number(value)
  if (!Number.isFinite(amount)) return 'Montant invalide'
  const code = currency?.trim().toUpperCase()
  if (!code) return amount.toLocaleString('fr-FR')
  try { return new Intl.NumberFormat('fr-FR', { style: 'currency', currency: code, maximumFractionDigits: code === 'XAF' ? 0 : 2 }).format(amount) }
  catch { return 'Devise invalide' }
}

const labels: Record<string, string> = { ACTIVE:'Active', PENDING_PAYMENT:'Paiement en attente', PENDING:'En attente', PROCESSING:'En traitement', COMPLETED:'Confirmé', PAID:'Payé', FAILED:'Échoué', CANCELLED:'Annulé', EXPIRED:'Expiré', SUSPENDED:'Suspendu', INACTIVE:'Inactive', PARTIAL:'Partiel', PARTIALLY_PAID:'Partiellement payé', OVERDUE:'En retard', REFUNDED:'Remboursé', GRACE:'Période de grâce', BILLABLE:'Facturable', NON_BILLABLE:'Non facturable', TERMINATED:'Terminé' }
export function businessStatusLabel(value?: string | null): string { return value ? labels[value.toUpperCase()] ?? 'État à vérifier' : 'Non renseigné' }
export function paymentStatusLabel(value?: string | null): string { return value ? labels[value.toUpperCase()] ?? 'Statut à vérifier' : 'Non disponible' }
export function paymentStatusClasses(value?: string | null): string { const v=value?.toUpperCase(); return ['COMPLETED','PAID'].includes(v ?? '') ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : ['FAILED','CANCELLED','OVERDUE'].includes(v ?? '') ? 'border-rose-200 bg-rose-50 text-rose-700' : ['PARTIAL','PARTIALLY_PAID'].includes(v ?? '') ? 'border-amber-200 bg-amber-50 text-amber-700' : 'border-slate-200 bg-slate-50 text-slate-700' }
export function licenseStatusClasses(value?: string | null): string { const v=value?.toUpperCase(); return v === 'ACTIVE' ? 'bg-emerald-100 text-emerald-700' : ['PENDING_PAYMENT','PENDING'].includes(v ?? '') ? 'bg-amber-100 text-amber-700' : ['EXPIRED','SUSPENDED','INACTIVE','CANCELLED'].includes(v ?? '') ? 'bg-rose-100 text-rose-700' : 'bg-slate-100 text-slate-600' }
