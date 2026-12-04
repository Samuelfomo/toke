import { jsPDF } from 'jspdf'
import autoTable from 'jspdf-autotable'
import type { RenewalProjectionData, RenewalProjectionEmployee } from '@/service/LicenseService'

export type RenewalNoticeAudience = 'admin' | 'manager'
export interface RenewalNoticeReview { blockers: string[]; warnings: string[]; readyToSign: boolean }

const C = { blue: [0, 74, 173] as [number, number, number], ink: [23, 43, 69] as [number, number, number], muted: [82, 101, 122] as [number, number, number], line: [214, 224, 235] as [number, number, number], pale: [238, 245, 252] as [number, number, number], amber: [255, 248, 235] as [number, number, number], amberInk: [125, 77, 0] as [number, number, number], red: [153, 27, 27] as [number, number, number] }
const LEFT = 16
const RIGHT = 194
const WIDTH = RIGHT - LEFT

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function dateZone(data: RenewalProjectionData): string {
  return text(data.organization?.timezone)
}

function validZone(zone: string): boolean {
  if (!zone) return false
  const offset = /^UTC([+-])(\d{1,2})(?::?(\d{2}))?$/.exec(zone)
  if (offset) return Number(offset[2]) <= 14 && Number(offset[3] ?? 0) <= 59 && (Number(offset[2]) < 14 || Number(offset[3] ?? 0) === 0)
  try { new Intl.DateTimeFormat('fr-FR', { timeZone: zone }).format(new Date()); return true } catch { return false }
}

function validDate(value: unknown): value is string {
  if (typeof value !== 'string' || !value.trim()) return false
  const raw = value.trim()
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw)
  if (dateOnly) return !Number.isNaN(Date.parse(`${raw}T00:00:00Z`))
  return /(?:Z|[+-]\d{2}:?\d{2})$/i.test(raw) && Number.isFinite(Date.parse(raw))
}

function civilDate(value: unknown, zone: string): string {
  if (!validDate(value)) return 'Date à confirmer'
  const raw = value.trim()
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw)
  if (dateOnly) return `${dateOnly[3]}/${dateOnly[2]}/${dateOnly[1]}`
  if (!validZone(zone)) return 'Date à confirmer · fuseau absent'
  try {
    const offset = /^UTC([+-])(\d{1,2})(?::?(\d{2}))?$/.exec(zone)
    const instant = new Date(raw)
    if (offset) {
      const direction = offset[1] === '+' ? 1 : -1
      instant.setTime(instant.getTime() + direction * (Number(offset[2]) * 60 + Number(offset[3] ?? 0)) * 60_000)
      return new Intl.DateTimeFormat('fr-FR', { timeZone: 'UTC', day: '2-digit', month: 'long', year: 'numeric', calendar: 'gregory', numberingSystem: 'latn' }).format(instant)
    }
    return new Intl.DateTimeFormat('fr-FR', { timeZone: zone, day: '2-digit', month: 'long', year: 'numeric', calendar: 'gregory', numberingSystem: 'latn' }).format(instant)
  } catch { return 'Date à confirmer' }
}

function civilShortDate(value: unknown, zone: string): string {
  if (!validDate(value)) return ''
  const raw = value.trim()
  const parts = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw)
  if (parts && /^\d{4}-\d{2}-\d{2}$/.test(raw)) return `${parts[3]}/${parts[2]}/${parts[1]}`
  if (!validZone(zone)) return ''
  try {
    const offset = /^UTC([+-])(\d{1,2})(?::?(\d{2}))?$/.exec(zone)
    const date = new Date(raw)
    if (offset) date.setTime(date.getTime() + (offset[1] === '+' ? 1 : -1) * (Number(offset[2]) * 60 + Number(offset[3] ?? 0)) * 60_000)
    return new Intl.DateTimeFormat('fr-FR', { timeZone: offset ? 'UTC' : zone, day: '2-digit', month: '2-digit', year: 'numeric', calendar: 'gregory', numberingSystem: 'latn' }).format(date)
  } catch { return '' }
}

function dateEpoch(value: unknown): number | null {
  return validDate(value) && !/^\d{4}-\d{2}-\d{2}$/.test(value) ? Date.parse(value) : null
}

function formatMoney(value: unknown, currency?: string | null): string {
  if (value === null || value === undefined || value === '') return 'À confirmer'
  const raw = String(value).trim()
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(raw)
  if (!match) return 'Montant à vérifier'
  const grouped = match[2].replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0')
  const amount = `${match[1]}${grouped}${match[3] ? `,${match[3]}` : ''}`
  const code = currency?.trim().toUpperCase()
  return code === 'XAF' ? `${amount} FCFA` : code ? `${amount} ${code}` : amount
}

function localAmountsReconcile(data: RenewalProjectionData): boolean | null {
  const cents = (value: unknown): bigint | null => {
    const match = /^(\d{1,10})(?:\.(\d{1,2}))?$/.exec(String(value ?? '').trim())
    return match ? BigInt(match[1]) * 100n + BigInt((match[2] ?? '').padEnd(2, '0')) : null
  }
  const subtotal = cents(data.financial?.subtotal_local)
  const tax = cents(data.financial?.tax_amount_local)
  const total = cents(data.financial?.total_amount_local)
  if (subtotal === null || tax === null || total === null) return null
  const delta = total - subtotal - tax
  if (delta === 0n) return true
  // Apply only the server's documented XAF whole-FCFA rounding tolerance.
  return data.financial?.currency === 'XAF' && total % 100n === 0n && delta >= -49n && delta <= 50n
}

function offerLabel(code: unknown): { label: string; recognized: boolean } {
  const key = text(code).toUpperCase()
  if (key === 'CLOUD_FLEX') return { label: 'Toké Cloud Flex', recognized: true }
  return { label: 'Offre TOKÉ · libellé commercial non fourni', recognized: false }
}

function addressText(value: unknown): string {
  if (typeof value === 'string') return value.trim()
  if (!value || typeof value !== 'object') return ''
  const address = value as Record<string, unknown>
  const fields = ['address_line_1', 'address_line1', 'line_1', 'street', 'place_name', 'location', 'address_line_2', 'address_line2', 'postal_code', 'district', 'city', 'region', 'country']
  const parts: string[] = []
  for (const key of fields) {
    const v = address[key]
    if (typeof v === 'string' && v.trim() && !parts.includes(v.trim())) parts.push(v.trim())
  }
  return parts.join(', ')
}

function countryLabel(code: unknown): string {
  const value = text(code).toUpperCase()
  return value === 'CM' ? 'Cameroun' : ''
}

function statusLabel(value: unknown): string {
  const key = text(value).toUpperCase()
  const labels: Record<string, string> = { ACTIVE: 'Active', PENDING_PAYMENT: 'Paiement en attente', PENDING: 'En attente', PROCESSING: 'En traitement', COMPLETED: 'Confirmé', PAID: 'Payé', FAILED: 'Échoué', CANCELLED: 'Annulé', EXPIRED: 'Expiré', SUSPENDED: 'Suspendu', INACTIVE: 'Inactive', PARTIAL: 'Partiel', PARTIALLY_PAID: 'Partiellement payé', OVERDUE: 'En retard', REFUNDED: 'Remboursé', BILLABLE: 'Facturable', NON_BILLABLE: 'Non facturable', TERMINATED: 'Terminé', NOT_ATTESTED: 'Non attestée', COMPLETE: 'Complète', COMPLETED_DATA: 'Complète' }
  return labels[key] ?? (key ? 'État à vérifier' : 'Non renseigné')
}

function reasonLabel(code: unknown): string {
  const labels: Record<string, string> = {
    ACTIVITY_SIGNAL_IN_REFERENCE_PERIOD: 'Activité observée sur la période.',
    NO_ACTIVITY_SIGNAL_IN_REFERENCE_PERIOD: 'Aucun signal observé sur la période.',
    REFERENCE_ACTIVITY_UNAVAILABLE: 'Activité de référence non rapprochée.',
    MULTIPLE_LICENSE_RECORDS_REQUIRE_REVIEW: 'Plusieurs licences associées ; vérification requise.',
  }
  return labels[text(code)] ?? 'Motif à confirmer auprès de Toké.'
}

function frenchInteger(value: bigint): string {
  const ones = ['zéro', 'un', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf', 'dix', 'onze', 'douze', 'treize', 'quatorze', 'quinze', 'seize']
  const underHundred = (n: number): string => {
    if (n < 17) return ones[n]
    if (n < 20) return `dix-${ones[n - 10]}`
    if (n < 70) {
      const tens = Math.floor(n / 10) * 10
      const names: Record<number, string> = { 20: 'vingt', 30: 'trente', 40: 'quarante', 50: 'cinquante', 60: 'soixante' }
      const unit = n % 10
      return unit === 0 ? names[tens] : unit === 1 ? `${names[tens]} et un` : `${names[tens]}-${ones[unit]}`
    }
    if (n < 80) return n === 71 ? 'soixante et onze' : `soixante-${underHundred(n - 60)}`
    return n === 80 ? 'quatre-vingts' : `quatre-vingt-${underHundred(n - 80)}`
  }
  const underThousand = (n: number): string => {
    if (n < 100) return underHundred(n)
    const hundreds = Math.floor(n / 100)
    const rest = n % 100
    const prefix = hundreds === 1 ? 'cent' : `${ones[hundreds]} cent`
    return rest ? `${prefix} ${underHundred(rest)}` : hundreds > 1 ? `${prefix}s` : prefix
  }
  if (value < 1000n) return underThousand(Number(value))
  const groups: Array<[bigint, string]> = [[1_000_000_000n, 'milliard'], [1_000_000n, 'million'], [1000n, 'mille']]
  for (const [unit, label] of groups) {
    if (value >= unit) {
      const count = value / unit
      const rest = value % unit
      const prefix = label === 'mille' && count === 1n ? '' : `${frenchInteger(count)} `
      const suffix = label === 'mille' ? label : `${label}${count > 1n ? 's' : ''}`
      return `${prefix}${suffix}${rest ? ` ${frenchInteger(rest)}` : ''}`.trim()
    }
  }
  return String(value)
}

function amountInWords(value: unknown, currency?: string | null): string {
  const match = /^(\d{1,12})(?:\.(\d{1,2}))?$/.exec(String(value ?? '').trim())
  if (!match) return 'Montant en lettres indisponible'
  const unit = frenchInteger(BigInt(match[1]))
  const currencyName = currency?.toUpperCase() === 'XAF' ? 'francs CFA' : text(currency) || 'unités monétaires'
  const cents = Number((match[2] ?? '').padEnd(2, '0'))
  return `${unit} ${currencyName}${cents ? ` et ${String(cents).padStart(2, '0')}/100` : ''}`
}

function taxSummary(data: RenewalProjectionData): string {
  const taxes = (data.financial?.taxes ?? []).flatMap((entry) => {
    if (!entry || typeof entry !== 'object') return []
    const row = entry as Record<string, unknown>
    const name = text(row.tax_name ?? row.label ?? row.name)
    const rateRaw = text(row.tax_rate ?? row.rate ?? row.rate_percent)
    const rateNumber = Number(rateRaw.replace(',', '.'))
    const rate = rateRaw && Number.isFinite(rateNumber)
      ? `${(rateNumber <= 1 ? rateNumber * 100 : rateNumber).toLocaleString('fr-FR', { maximumFractionDigits: 4 })} %`
      : ''
    return name ? [`${name}${rate ? ` ${rate}` : ''}`] : []
  })
  return taxes.join(' · ')
}

function paymentMethodLabels(data: RenewalProjectionData): string[] {
  const unique = new Set<string>()
  for (const method of data.financial?.available_payment_methods ?? []) {
    const type = text(method.method_type ?? method.code).toUpperCase()
    const name = text(method.name)
    unique.add(type === 'CASH' ? 'Paiement comptant auprès d’un représentant TOKÉ habilité' : name || 'Moyen de règlement confirmé par TOKÉ')
  }
  return [...unique]
}

function warningLabel(warning: unknown): string {
  const value = text(warning).toLowerCase()
  if (value.includes('selected future capacity') || value.includes('missing signals'))
    return 'La capacité proposée concerne la période future. L’absence de signal ne prouve pas l’absence d’activité.'
  if (value.includes('signal coverage') || value.includes('current price'))
    return 'Estimation : la couverture des signaux n’est pas attestée ; les tarifs et taxes sont ceux actuellement communiqués par le serveur.'
  return 'Une réserve serveur est à examiner avant validation.'
}

function distinctEmployees(employees: RenewalProjectionEmployee[] = []): RenewalProjectionEmployee[] {
  const seen = new Set<string>()
  return employees.filter((employee) => {
    const guid = text(employee.employee_guid)
    if (!guid) return true
    if (seen.has(guid)) return false
    seen.add(guid)
    return true
  })
}

export function reviewRenewalProjection(data: RenewalProjectionData, audience: RenewalNoticeAudience): RenewalNoticeReview {
  const blockers: string[] = []
  const warnings: string[] = []
  const zone = dateZone(data)
  if (!validZone(zone)) blockers.push('Le fuseau horaire de l’organisation manque ou est invalide.')
  if (!validDate(data.generated_at)) blockers.push('La date de génération serveur est absente ou invalide.')
  if (!text(data.organization?.name)) blockers.push('L’identité de l’organisation est absente.')
  if (audience === 'admin') {
    if (!text(data.business_reference)) blockers.push('Aucune référence commerciale vérifiable n’est fournie.')
    for (const [field, label] of [['legal_name', 'raison sociale'], ['address', 'adresse'], ['phone', 'téléphone'], ['email', 'courriel'], ['website', 'site internet'], ['registration_number', 'identifiant légal'], ['tax_number', 'identifiant fiscal']] as const) {
      if (!text(data.issuer?.[field])) blockers.push(`La ${label} vérifiée de l’émetteur n’est pas configurée.`)
    }
    if (!offerLabel(data.offer).recognized) blockers.push('Le libellé commercial de l’offre n’est pas vérifiable.')
    if (!text(data.financial?.currency)) blockers.push('La devise du règlement n’est pas fournie.')
    if (!data.financial?.available_payment_methods?.length) blockers.push('Aucun moyen de règlement actif et compatible avec ce montant n’est configuré.')
    if (data.financial?.unit_price_local == null || formatMoney(data.financial.unit_price_local, data.financial.currency).includes('vérifier'))
      blockers.push('Le tarif unitaire HT en devise locale n’est pas fourni par le serveur.')
    const sums = localAmountsReconcile(data)
    if (sums === null) blockers.push('Un ou plusieurs montants locaux sont absents ou invalides.')
    else if (!sums) blockers.push('Le total TTC ne correspond pas à la somme HT et taxes fournie par le serveur.')
    if (data.financial?.reconciliation_required) blockers.push('Le serveur signale une réconciliation financière nécessaire.')
    const start = dateEpoch(data.next_period?.start)
    const issued = dateEpoch(data.generated_at)
    if (start === null || dateEpoch(data.next_period?.end) === null || dateEpoch(data.next_period?.end)! <= start)
      blockers.push('Les bornes de la période proposée sont absentes ou incohérentes.')
    else if (issued !== null && start <= issued)
      blockers.push(`La période proposée a déjà commencé (${civilDate(data.next_period?.start, zone)}).`)
    const duration = data.renewal_duration_months
    if (!Number.isInteger(duration) || Number(duration) <= 0) blockers.push('La durée du renouvellement n’est pas fournie.')
    const minimum = data.capacity?.minimum_seats
    const selected = data.capacity?.proposed_seats
    if (!Number.isInteger(minimum) || !Number.isInteger(selected) || Number(selected) < Number(minimum))
      blockers.push('La capacité sélectionnée ne peut pas être vérifiée par rapport au minimum contractuel.')
    const employees = distinctEmployees(data.employees)
    const visibleActive = employees.filter((employee) => Number(employee.activity?.active_days) > 0).length
    const serverActive = data.capacity?.active_employees_observed
    if (!Number.isInteger(serverActive)) blockers.push('Le nombre d’actifs retenu par le serveur n’est pas fourni.')
    if (Number.isInteger(serverActive) && visibleActive !== serverActive)
      blockers.push(`Le serveur retient ${serverActive} collaborateurs actifs, mais l’annexe en justifie ${visibleActive}.`)
    if (data.identity_mapping_complete === false) blockers.push('Le rapprochement de l’annexe avec les identités historiques est incomplet.')
    if (typeof serverActive === 'number' && Number.isInteger(serverActive) && typeof selected === 'number' && Number.isInteger(selected) && selected < serverActive)
      blockers.push('La capacité sélectionnée est inférieure au nombre d’actifs retenu par le serveur.')
    if (data.provisional || data.reference_period?.provisional) warnings.push('Calcul provisoire : la période d’activité de référence n’est pas clôturée ou attestée.')
    const taxRows = data.financial?.taxes ?? []
    if (!taxRows.length) warnings.push('Le détail des taux de taxe n’est pas fourni ; seul le total des taxes serveur est présenté.')
  }
  for (const warning of data.warnings ?? []) warnings.push(warningLabel(warning))
  return { blockers: [...new Set(blockers)], warnings: [...new Set(warnings)], readyToSign: blockers.length === 0 }
}

function drawSection(doc: jsPDF, label: string, y: number): number {
  doc.setFont('helvetica', 'bold'); doc.setFontSize(9); doc.setTextColor(...C.blue)
  doc.text(label, LEFT, y)
  doc.setDrawColor(...C.line); doc.setLineWidth(0.35); doc.line(LEFT, y + 2.4, RIGHT, y + 2.4)
  return y + 7
}

function drawField(doc: jsPDF, label: string, value: string, x: number, y: number, width = 82, size = 9): void {
  doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(...C.muted); doc.text(label, x, y)
  doc.setFont('helvetica', 'bold'); doc.setFontSize(size); doc.setTextColor(...C.ink)
  doc.text(doc.splitTextToSize(value, width), x, y + 4.7)
}

function drawSignatureBoxes(doc: jsPDF, y: number, audience: RenewalNoticeAudience, ready: boolean): void {
  const gap = 6
  const boxWidth = (WIDTH - gap) / 2
  const height = 52
  const titles = audience === 'admin' ? ['Pour TOKÉ · représentant', 'Pour le client · représentant habilité'] : ['Pour TOKÉ · représentant', 'Pour l’équipe · prise de connaissance']
  const intro = audience === 'manager'
    ? 'Signature de prise de connaissance uniquement · sans engagement financier.'
    : ready ? 'Accord sur le renouvellement · cette signature ne constitue pas un reçu.' : 'BROUILLON · Ne pas signer avant la correction des réserves ci-dessus.'
  doc.setFont('helvetica', 'bold'); doc.setFontSize(8); doc.setTextColor(...(audience === 'admin' && !ready ? C.red : C.ink))
  doc.text(intro, LEFT, y)
  const top = y + 4
  for (let i = 0; i < 2; i++) {
    const x = LEFT + i * (boxWidth + gap)
    doc.setDrawColor(...C.line); doc.setFillColor(255, 255, 255); doc.roundedRect(x, top, boxWidth, height, 1.5, 1.5, 'FD')
    doc.setFont('helvetica', 'bold'); doc.setFontSize(8); doc.setTextColor(...C.ink); doc.text(titles[i], x + 4, top + 5)
    doc.setFont('helvetica', 'normal'); doc.setFontSize(7); doc.setTextColor(...C.muted)
    doc.text('Nom et prénom :', x + 4, top + 11)
    doc.line(x + 28, top + 11.5, x + boxWidth - 4, top + 11.5)
    doc.text('Fonction :', x + 4, top + 16)
    doc.line(x + 20, top + 16.5, x + boxWidth - 4, top + 16.5)
    doc.text('Date :', x + 4, top + 21)
    doc.line(x + 15, top + 21.5, x + boxWidth - 4, top + 21.5)
    if (audience === 'admin' && i === 1) {
      doc.setFont('helvetica', 'bold'); doc.setTextColor(...C.ink); doc.text(ready ? 'Bon pour accord' : 'Accord après validation du brouillon', x + 4, top + 27)
    }
    doc.setDrawColor(180, 194, 210); doc.line(x + 4, top + height - 9, x + boxWidth - 4, top + height - 9)
    doc.setFont('helvetica', 'normal'); doc.setFontSize(6.5); doc.setTextColor(...C.muted)
    doc.text('Signature et cachet', x + 4, top + height - 4)
  }
}

function addPageFooter(doc: jsPDF, audience: RenewalNoticeAudience, demo: boolean, logoDataUrl?: string, official = false): void {
  const count = doc.getNumberOfPages()
  for (let page = 1; page <= count; page++) {
    doc.setPage(page)
    if (page > 1) {
      drawLogo(doc, logoDataUrl)
      doc.setFont('helvetica', 'bold'); doc.setFontSize(12); doc.setTextColor(...C.ink)
      doc.text(audience === 'admin' ? (page === 2 ? 'ANNEXE NOMINATIVE' : 'ANNEXE NOMINATIVE · SUITE') : (page === 2 ? 'ANNEXE DE L’ÉQUIPE' : 'ANNEXE DE L’ÉQUIPE · SUITE'), RIGHT, 20, { align: 'right' })
      doc.setDrawColor(...C.blue); doc.setLineWidth(0.8); doc.line(LEFT, 29, RIGHT, 29)
      if (demo) { doc.setFontSize(6.5); doc.setTextColor(...C.red); doc.text('DÉMONSTRATION · DONNÉES FICTIVES', RIGHT, 34, { align: 'right' }) }
    }
    doc.setDrawColor(...C.line); doc.setLineWidth(0.25); doc.line(LEFT, 284, RIGHT, 284)
    doc.setFont('helvetica', 'normal'); doc.setFontSize(7); doc.setTextColor(...C.muted)
    doc.text(`${demo ? 'DONNÉES FICTIVES · ' : ''}${audience === 'admin' ? `${official ? 'Avis émis' : 'Estimation de renouvellement'} · non acquitté · ne constitue pas un reçu` : 'Document informatif · aucune imputation financière d’équipe établie'}`, LEFT, 289)
    doc.text(`${page} / ${count}`, RIGHT, 289, { align: 'right' })
  }
}

function employeeTableRows(employees: RenewalProjectionEmployee[], zone: string) {
  return distinctEmployees(employees).map((employee, index) => {
    const name = text(employee.name) || 'Collaborateur à identifier'
    const code = text(employee.employee_code)
    const identity = code ? `${name}\nMatricule : ${code}` : name
    const teams = [...new Set((employee.team_names ?? []).map(text).filter(Boolean))]
    const days = employee.activity?.active_days
    const activity = days == null ? 'Activité non rapprochée' : Number(days) > 0 ? `${days} jour(s) actif(s)` : 'Aucune activité observée'
    const lastDate = civilShortDate(employee.activity?.last_activity, zone)
    const last = lastDate ? `Dernier signal : ${lastDate}` : ''
    const status = `Licence ${statusLabel(employee.contractual_status).toLowerCase()} · ${statusLabel(employee.billing_status).toLowerCase()}`
    const reason = `${reasonLabel(employee.inclusion_reason)}\n${status}`
    return [String(index + 1), identity, teams.join(', '), [activity, last].filter(Boolean).join('\n'), reason]
  })
}

function drawLogo(doc: jsPDF, logoDataUrl?: string): void {
  if (logoDataUrl) {
    try {
      const page = doc.getCurrentPageInfo().pageNumber
      doc.addImage(logoDataUrl, 'PNG', LEFT, 10, 37, 14, `toke-logo-${page}`)
      return
    } catch { /* branded wordmark fallback below */ }
  }
  doc.setFont('helvetica', 'bold'); doc.setFontSize(18); doc.setTextColor(...C.blue); doc.text('TOKÉ', LEFT, 22)
}

function pageHeader(doc: jsPDF, logo: string | undefined, title: string, small = false, demo = false): number {
  drawLogo(doc, logo)
  doc.setFont('helvetica', 'bold'); doc.setFontSize(small ? 12 : 14); doc.setTextColor(...C.ink)
  doc.text(title, RIGHT, 20, { align: 'right' })
  doc.setDrawColor(...C.blue); doc.setLineWidth(0.8); doc.line(LEFT, 29, RIGHT, 29)
  if (demo) { doc.setFontSize(6.5); doc.setTextColor(...C.red); doc.text('DÉMONSTRATION · DONNÉES FICTIVES', RIGHT, 34, { align: 'right' }) }
  return 38
}

function drawReviewBox(doc: jsPDF, review: RenewalNoticeReview, y: number, width = WIDTH, allDetails = false): number {
  const messages = review.blockers.length
    ? allDetails ? review.blockers : [review.blockers[0], ...(review.blockers.length > 1 ? [`${review.blockers.length - 1} autre(s) réserve(s) bloquante(s) détaillée(s) en annexe.`] : [])]
    : review.warnings.slice(0, allDetails ? undefined : 1)
  if (!messages.length) return y
  const first = review.blockers.length ? `BROUILLON · ${messages[0]}` : messages[0]
  doc.setFont('helvetica', 'bold'); doc.setFontSize(7.5)
  const firstLines = doc.splitTextToSize(first, width - 8)
  const other = messages.slice(1).map((item) => `• ${item}`)
  doc.setFont('helvetica', 'normal'); doc.setFontSize(7)
  const restLines = other.flatMap((item) => doc.splitTextToSize(item, width - 8))
  const height = Math.max(12, 5 + 3.6 * (firstLines.length + restLines.length))
  doc.setFillColor(...(review.blockers.length ? C.amber : C.pale)); doc.roundedRect(LEFT, y, width, height, 1.5, 1.5, 'F')
  doc.setTextColor(...(review.blockers.length ? C.amberInk : C.ink)); doc.setFont('helvetica', 'bold'); doc.setFontSize(7.5)
  doc.text(firstLines, LEFT + 4, y + 5)
  if (restLines.length) { doc.setFont('helvetica', 'normal'); doc.setFontSize(7); doc.text(restLines, LEFT + 4, y + 5 + firstLines.length * 3.6) }
  return y + height + 4
}

export function generateRenewalNoticePdf(data: RenewalProjectionData, audience: RenewalNoticeAudience, logoDataUrl?: string, demo = false, official = false): { bytes: Uint8Array; review: RenewalNoticeReview } {
  const admin = audience === 'admin'
  const doc = new jsPDF({ format: 'a4', orientation: 'portrait', unit: 'mm', compress: true })
  const zone = dateZone(data)
  const review = reviewRenewalProjection(data, audience)
  if (official && !review.readyToSign) throw new Error('L’avis ne peut pas être émis : des données commerciales restent à valider.')
  let y = pageHeader(doc, logoDataUrl, admin ? 'AVIS DE RENOUVELLEMENT DE LICENCE TOKÉ' : 'ÉTAT DE RENOUVELLEMENT · ÉQUIPE', false, demo)

  doc.setFont('helvetica', 'bold'); doc.setFontSize(15); doc.setTextColor(...C.ink)
  doc.text(admin ? 'Licence TOKÉ · avis de renouvellement' : 'Licences individuelles de l’équipe', LEFT, y)
  y += 6
  doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(...C.muted)
  doc.text(`Émis le ${civilDate(data.generated_at, zone)}`, LEFT, y)
  const businessReference = text(data.business_reference)
  if (admin) doc.text(`Référence commerciale : ${businessReference || 'à attribuer'}`, RIGHT, y, { align: 'right' })
  y += 7

  const address = addressText(data.organization?.billing_address)
  const org = text(data.organization?.name) || 'Organisation à identifier'
  const commercialDetails = [text(data.organization?.short_name), text(data.organization?.registration_number) ? `N° ${text(data.organization?.registration_number)}` : '', countryLabel(data.organization?.country_code)].filter(Boolean).join(' · ')
  if (admin) {
    doc.setDrawColor(...C.line); doc.line(LEFT + 87, y, LEFT + 87, y + 21)
    doc.setFont('helvetica', 'bold'); doc.setFontSize(7); doc.setTextColor(...C.blue); doc.text('ÉMETTEUR', LEFT, y + 3)
    const issuerName = text(data.issuer?.legal_name) || 'TOKÉ'
    doc.setFontSize(8.5); doc.setTextColor(...C.ink); doc.text(doc.splitTextToSize(issuerName, 80), LEFT, y + 9)
    doc.setFont('helvetica', 'normal'); doc.setFontSize(6.8); doc.setTextColor(...C.muted)
    const issuerLines = [text(data.issuer?.address), text(data.issuer?.phone), text(data.issuer?.email), text(data.issuer?.website), text(data.issuer?.registration_number) ? `N° ${text(data.issuer?.registration_number)}` : '', text(data.issuer?.tax_number) ? `N° fiscal ${text(data.issuer?.tax_number)}` : ''].filter(Boolean)
    const wrappedIssuerLines = issuerLines.flatMap((line) => doc.splitTextToSize(line, 80))
    doc.text(wrappedIssuerLines, LEFT, y + 14)
    doc.setFont('helvetica', 'bold'); doc.setFontSize(7); doc.setTextColor(...C.blue); doc.text('CLIENT', LEFT + 93, y + 3)
    doc.setFont('helvetica', 'bold'); doc.setFontSize(9); doc.setTextColor(...C.ink)
    const organizationLines = doc.splitTextToSize(org, 81)
    doc.text(organizationLines, LEFT + 93, y + 9)
    doc.setFont('helvetica', 'normal'); doc.setFontSize(7); doc.setTextColor(...C.muted)
    const contacts = [text(data.organization?.billing_email), text(data.organization?.billing_phone)].filter(Boolean).join(' · ')
    const detailLines = [commercialDetails, address, contacts, text(data.organization?.tax_number) ? `Identifiant fiscal ${text(data.organization?.tax_number)}` : ''].filter(Boolean)
    const detailsY = y + 9 + organizationLines.length * 4 + 1
    const wrappedDetails = detailLines.flatMap((line) => doc.splitTextToSize(line, 81))
    doc.text(wrappedDetails, LEFT + 93, detailsY)
    y += Math.max(30, 14 + wrappedIssuerLines.length * 3.4 + 2, detailsY - y + wrappedDetails.length * 3.4 + 2)
  } else {
    doc.setFont('helvetica', 'bold'); doc.setFontSize(7); doc.setTextColor(...C.blue); doc.text('ORGANISATION', LEFT, y + 3)
    doc.setFontSize(10); doc.setTextColor(...C.ink); doc.text(doc.splitTextToSize(org, 150), LEFT, y + 9)
    y += 15
  }

  if (admin) {
    y = drawSection(doc, 'Proposition de renouvellement', y)
    const offer = offerLabel(data.offer)
    drawField(doc, 'Offre', offer.label, LEFT, y, 48)
    drawField(doc, 'Période proposée', `${civilDate(data.next_period?.start, zone)} au ${civilDate(data.next_period?.end, zone)}`, 68, y, 67)
    drawField(doc, 'Durée', data.renewal_duration_months ? `${data.renewal_duration_months} mois` : 'À confirmer', 146, y, 48)
    y += 14
    drawField(doc, 'Échéance de règlement', civilDate(data.financial?.payment_due_date, zone), LEFT, y, 48)
    drawField(doc, 'Période d’activité de référence', `${civilDate(data.reference_period?.start, zone)} au ${civilDate(data.reference_period?.end, zone)}`, 68, y, 67)
    drawField(doc, 'Modalités de règlement', paymentMethodLabels(data).join(', ') || 'À confirmer', 146, y, 48, 7.2)
    y += 14

    y = drawSection(doc, 'Capacité et justification', y)
    const metrics = [
      ['Minimum contractuel', data.capacity?.minimum_seats],
      ['Capacité déjà payée', data.capacity?.paid_seats],
      ['Collaborateurs actifs observés', data.capacity?.active_employees_observed],
      ['Capacité suggérée', data.capacity?.suggested_seats],
      ['Capacité sélectionnée', data.capacity?.proposed_seats],
    ] as const
    const metricW = WIDTH / metrics.length
    metrics.forEach(([label, value], i) => {
      const x = LEFT + i * metricW
      if (i) { doc.setDrawColor(...C.line); doc.line(x - 2, y - 1, x - 2, y + 12) }
      doc.setFont('helvetica', 'normal'); doc.setFontSize(6.5); doc.setTextColor(...C.muted); doc.text(doc.splitTextToSize(label, metricW - 4), x, y)
      doc.setFont('helvetica', 'bold'); doc.setFontSize(12); doc.setTextColor(...C.ink); doc.text(value == null ? '—' : String(value), x, y + 10)
    })
    y += 18
    doc.setFont('helvetica', 'normal'); doc.setFontSize(7); doc.setTextColor(...C.muted)
    doc.text('Le minimum contractuel fixe le seuil prévu au contrat. La capacité payée correspond aux places déjà réglées. L’effectif observé sert à justifier la capacité retenue pour la prochaine couverture.', LEFT, y, { maxWidth: WIDTH })
    y += 7

    y = drawSection(doc, 'Détail du montant', y)
    autoTable(doc, {
      startY: y,
      head: [['Service', 'Qté', 'Durée', 'Prix mensuel HT', 'Hors taxes', 'Taxes', 'Total TTC']],
      body: [[offer.label, data.capacity?.proposed_seats == null ? '—' : String(data.capacity.proposed_seats), data.renewal_duration_months ? `${data.renewal_duration_months} mois` : 'À confirmer', formatMoney(data.financial?.unit_price_local, data.financial?.currency), formatMoney(data.financial?.subtotal_local, data.financial?.currency), formatMoney(data.financial?.tax_amount_local, data.financial?.currency), formatMoney(data.financial?.total_amount_local, data.financial?.currency)]],
      margin: { left: LEFT, right: 16 }, theme: 'grid',
      styles: { font: 'helvetica', fontSize: 6.8, cellPadding: 2, overflow: 'linebreak', textColor: C.ink, lineColor: C.line, lineWidth: 0.2 },
      headStyles: { fillColor: C.blue, textColor: 255, fontStyle: 'bold', fontSize: 6.8 },
      columnStyles: { 0: { cellWidth: 36 }, 1: { cellWidth: 12 }, 2: { cellWidth: 18 }, 3: { cellWidth: 24 }, 4: { cellWidth: 27 }, 5: { cellWidth: 25 }, 6: { cellWidth: 36, fontStyle: 'bold' } },
    })
    y = (doc as any).lastAutoTable.finalY + 5
    doc.setFont('helvetica', 'normal'); doc.setFontSize(6.8); doc.setTextColor(...C.muted)
    doc.text(`Tarif complémentaire : ${formatMoney(data.financial?.unit_price_usd, 'USD')} HT par place et par mois.`, LEFT, y)
    y += 4
    doc.setFillColor(...C.pale); doc.roundedRect(LEFT, y, WIDTH, 17, 1.5, 1.5, 'F')
    doc.setFont('helvetica', 'bold'); doc.setFontSize(8); doc.setTextColor(...C.ink); doc.text(`MONTANT TOTAL TTC · ${official ? 'NON ACQUITTÉ' : 'ESTIMATION — NON ACQUITTÉ'}`, LEFT + 4, y + 10.5)
    doc.setFontSize(14); doc.setTextColor(...C.blue); doc.text(formatMoney(data.financial?.total_amount_local, data.financial?.currency), RIGHT - 4, y + 11, { align: 'right' })
    y += 21
    doc.setFont('helvetica', 'normal'); doc.setFontSize(7); doc.setTextColor(...C.ink)
    doc.text(doc.splitTextToSize(`En toutes lettres : ${amountInWords(data.financial?.total_amount_local, data.financial?.currency)}.`, WIDTH), LEFT, y)
    y += 5
    doc.text(`Bénéficiaire : ${text(data.issuer?.legal_name) || 'TOKÉ'}. Avis non acquitté.`, LEFT, y)
    y += 5
    const taxNames = taxSummary(data)
    if (taxNames) {
      doc.setFont('helvetica', 'normal'); doc.setFontSize(6.8); doc.setTextColor(...C.muted)
      doc.text(`Taux appliqués selon le serveur : ${taxNames}`, LEFT, y)
      y += 4
    }
    if (data.financial?.currency === 'XAF') {
      doc.setFont('helvetica', 'normal'); doc.setFontSize(6.8); doc.setTextColor(...C.muted)
      doc.text('Les montants FCFA reproduisent les décimales exactes retournées par le serveur.', LEFT, y)
      y += 4
    }
    const rounding = data.financial?.local_rounding
    if (rounding?.policy) {
      doc.setFont('helvetica', 'normal'); doc.setFontSize(6.8); doc.setTextColor(...C.muted)
      const delta = Number(rounding.delta_cents)
      const roundingText = Number.isFinite(delta) && delta !== 0
        ? `Écart de normalisation serveur : ${delta > 0 ? '+' : ''}${(delta / 100).toFixed(2).replace('.', ',')} ${data.financial?.currency === 'XAF' ? 'FCFA' : data.financial?.currency}.`
        : 'Aucun écart de normalisation serveur.'
      const policy = rounding.policy === 'XAF_NEAREST_INTEGER_HALF_UP'
        ? 'arrondi du total au franc CFA le plus proche'
        : rounding.policy === 'DECIMAL' ? 'calcul au centime' : 'règle de montant appliquée'
      doc.text(`Règle de calcul : ${policy}. ${roundingText}`, LEFT, y)
      y += 4
    }
    if (!official) drawReviewBox(doc, review, y)
    drawSignatureBoxes(doc, 226, audience, review.readyToSign)

    // A separate portrait appendix keeps the first page commercial and printable.
    doc.addPage()
    y = 38
    doc.setFont('helvetica', 'bold'); doc.setFontSize(12); doc.setTextColor(...C.ink); doc.text('Activité de référence', LEFT, y)
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(...C.muted)
    doc.text(`${org} · ${civilDate(data.reference_period?.start, zone)} au ${civilDate(data.reference_period?.end, zone)}`, LEFT, y + 6)
    y += 12
    if (!official && (!review.readyToSign || review.warnings.length)) y = drawReviewBox(doc, review, y, WIDTH, true)
    autoTable(doc, {
      startY: y,
      head: [['N°', 'Collaborateur · matricule', 'Équipe', 'Activité observée', 'Justification de prise en compte']],
      body: employeeTableRows(data.employees ?? [], zone),
      margin: { left: LEFT, right: 16, top: 37, bottom: 20 }, theme: 'grid',
      styles: { font: 'helvetica', fontSize: 7, cellPadding: 1.8, overflow: 'linebreak', valign: 'middle', textColor: C.ink, lineColor: C.line, lineWidth: 0.2 },
      headStyles: { fillColor: C.blue, textColor: 255, fontStyle: 'bold', fontSize: 6.8 },
      alternateRowStyles: { fillColor: [247, 249, 252] },
      rowPageBreak: 'avoid',
      columnStyles: { 0: { cellWidth: 8, halign: 'center' }, 1: { cellWidth: 48 }, 2: { cellWidth: 29 }, 3: { cellWidth: 40 }, 4: { cellWidth: 53 } },
      didParseCell: (hook) => { if (hook.section === 'body' && hook.column.index === 1 && String(hook.cell.raw).includes('\nMatricule :')) hook.cell.styles.fontSize = 6.5 },
    })
    const finalY = (doc as any).lastAutoTable.finalY
    doc.setFont('helvetica', 'normal'); doc.setFontSize(7); doc.setTextColor(...C.muted)
    if (data.identity_mapping_complete === false) {
      const historicNote = 'Limite de rapprochement : un collaborateur sorti du référentiel Tenant peut ne pas être identifiable dans cette annexe historique.'
      const noteLines = doc.splitTextToSize(historicNote, WIDTH)
      if (finalY + noteLines.length * 3.5 + 8 < 278) doc.text(noteLines, LEFT, finalY + 6)
      else { doc.addPage(); doc.text(noteLines, LEFT, 40) }
    }
  } else {
    y = drawSection(doc, 'Période d’activité observée', y)
    drawField(doc, 'Période de référence', `${civilDate(data.reference_period?.start, zone)} au ${civilDate(data.reference_period?.end, zone)}`, LEFT, y, 86)
    drawField(doc, 'Complétude', statusLabel(data.reference_period?.completeness), 112, y, 82)
    y += 17
    doc.setFillColor(...C.amber); doc.roundedRect(LEFT, y, WIDTH, 14, 1.5, 1.5, 'F')
    doc.setFont('helvetica', 'bold'); doc.setFontSize(8); doc.setTextColor(...C.amberInk)
    doc.text('Montant de renouvellement de l’équipe non établi · aucune capacité globale affichée', LEFT + 4, y + 8.5)
    y += 23
    drawSignatureBoxes(doc, y, audience, false)
    doc.addPage()
    y = 38
    doc.setFont('helvetica', 'bold'); doc.setFontSize(12); doc.setTextColor(...C.ink); doc.text('Collaborateurs du périmètre autorisé', LEFT, y)
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(...C.muted)
    doc.text(`${org} · période de référence : ${civilDate(data.reference_period?.start, zone)} au ${civilDate(data.reference_period?.end, zone)}`, LEFT, y + 6)
    y += 12
    autoTable(doc, {
      startY: y,
      head: [['N°', 'Collaborateur · matricule', 'Équipe', 'Activité observée', 'Justification de prise en compte']],
      body: employeeTableRows(data.employees ?? [], zone),
      margin: { left: LEFT, right: 16, top: 37, bottom: 20 }, theme: 'grid',
      styles: { font: 'helvetica', fontSize: 7, cellPadding: 1.8, overflow: 'linebreak', valign: 'middle', textColor: C.ink, lineColor: C.line, lineWidth: 0.2 },
      headStyles: { fillColor: C.blue, textColor: 255, fontStyle: 'bold', fontSize: 6.8 },
      alternateRowStyles: { fillColor: [247, 249, 252] },
      rowPageBreak: 'avoid',
      columnStyles: { 0: { cellWidth: 8, halign: 'center' }, 1: { cellWidth: 48 }, 2: { cellWidth: 29 }, 3: { cellWidth: 40 }, 4: { cellWidth: 53 } },
    })
  }
  addPageFooter(doc, audience, demo, logoDataUrl, official)
  return { bytes: new Uint8Array(doc.output('arraybuffer')), review }
}
