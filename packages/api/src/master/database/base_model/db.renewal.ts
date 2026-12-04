import type { Sequelize } from 'sequelize';
import { createHash } from 'node:crypto';

import { TableInitializer } from '../db.initializer.js';

import { calculateRenewalPreview, previewRenewal } from './db.renewal-preview.js';
import { prepareRenewal } from './db.renewal-preparation.js';

export class RenewalNoticeConflictError extends Error {}
export class RenewalNoticeNotReadyError extends Error {}

/** DBD specialisee : connexion et transactions des renouvellements existants. */
export default class RenewalDb {
  constructor(private readonly connection?: Sequelize) {}

  preview(licenseGuid: number, selection: Record<string, any> = {}) {
    return previewRenewal(this.database(), licenseGuid, selection);
  }

  prepare(licenseGuid: number, input: Record<string, any>) {
    return prepareRenewal(this.database(), licenseGuid, input);
  }

  async issueNotice(licenseGuid: number, idempotencyKey: string, actorGuid: string, snapshot: Record<string, unknown>) {
    const db = this.database();
    return db.transaction(async (transaction) => {
      const license = await db.query<any>(
        'SELECT guid, tenant FROM xa_global_license WHERE guid=:guid FOR SHARE',
        { replacements: { guid: licenseGuid }, transaction, type: 'SELECT' as any },
      );
      if (!license.length) throw new Error('License not found');
      const [tenantRows] = await db.query<any>(
        'SELECT name,timezone FROM xa_tenant WHERE id=:tenant',
        { replacements: { tenant: license[0].tenant }, transaction, type: 'SELECT' as any },
      );
      if (!tenantRows.length || String((snapshot.organization as any)?.name ?? '') !== String(tenantRows[0].name ?? '') ||
        String((snapshot.organization as any)?.timezone ?? '') !== String(tenantRows[0].timezone ?? ''))
        throw new RenewalNoticeNotReadyError('Notice organization does not match the licensed tenant');
      const issueDate = new Date(String(snapshot.generated_at ?? ''));
      const zone = String((snapshot.organization as any)?.timezone ?? 'UTC');
      const year = Number(new Intl.DateTimeFormat('en', { timeZone: zone, year: 'numeric' }).format(issueDate));
      if (!Number.isInteger(year) || year < 2000 || year > 9999) throw new Error('Invalid notice issue date');
      const intent = {
        license_guid: licenseGuid,
        offer: snapshot.offer,
        next_period: snapshot.next_period,
        renewal_duration_months: snapshot.renewal_duration_months,
        capacity: (snapshot.capacity as any)?.proposed_seats,
        financial: (() => {
          const value = snapshot.financial as any;
          return value && { currency: value.currency, unit_price_local: value.unit_price_local, subtotal_local: value.subtotal_local, tax_amount_local: value.tax_amount_local, total_amount_local: value.total_amount_local, method: value.available_payment_methods?.map((item: any) => item.code).sort() };
        })(),
      };
      const intentHash = createHash('sha256').update(JSON.stringify(intent)).digest('hex');
      const [existing] = await db.query<any>(
        'SELECT business_reference,snapshot,issued_at,intent_hash FROM xa_license_renewal_notice WHERE license_guid=:license AND idempotency_key=:key',
        { replacements: { license: licenseGuid, key: idempotencyKey }, transaction, type: 'SELECT' as any },
      );
      if (existing.length) {
        if (existing[0].intent_hash !== intentHash) throw new RenewalNoticeConflictError('Idempotency key conflicts with a different renewal notice intention');
        return existing[0];
      }
      const financial = snapshot.financial as any;
      const capacity = snapshot.capacity as any;
      const months = Number(snapshot.renewal_duration_months);
      const seats = Number(capacity?.proposed_seats);
      if (!Number.isInteger(months) || !Number.isInteger(seats))
        throw new RenewalNoticeNotReadyError('Notice duration or capacity is invalid');
      const serverPreview = await calculateRenewalPreview(db, licenseGuid, transaction, {
        billing_cycle_months: months,
        requested_seats: seats,
      });
      const sameDate = (a: unknown, b: unknown) => Date.parse(String(a)) === Date.parse(String(b));
      if (serverPreview.reconciliation_required ||
        !sameDate(serverPreview.period_start, (snapshot.next_period as any)?.start) ||
        !sameDate(serverPreview.period_end, (snapshot.next_period as any)?.end) ||
        String(serverPreview.billing_currency_code) !== String(financial?.currency) ||
        String(serverPreview.unit_price_local) !== String(financial?.unit_price_local) ||
        String(serverPreview.subtotal_local) !== String(financial?.subtotal_local) ||
        String(serverPreview.tax_amount_local) !== String(financial?.tax_amount_local) ||
        String(serverPreview.total_amount_local) !== String(financial?.total_amount_local) ||
        Number(serverPreview.requested_seats) !== Number(capacity?.proposed_seats) ||
        Number(serverPreview.billing_cycle_months) !== Number(snapshot.renewal_duration_months))
        throw new RenewalNoticeNotReadyError('Notice data no longer matches the current Master renewal projection');
      const permittedCash = (serverPreview.available_payment_methods ?? [])
        .filter((method: any) => String(method.method_type).toUpperCase() === 'CASH')
        .map((method: any) => String(method.code)).sort();
      const declaredCash = (financial?.available_payment_methods ?? []).map((method: any) => String(method.code)).sort();
      if (!permittedCash.length || JSON.stringify(permittedCash) !== JSON.stringify(declaredCash))
        throw new RenewalNoticeNotReadyError('Notice payment instructions do not match an active Master payment method');
      const [sequence] = await db.query<any>(
        `SELECT nextval(pg_get_serial_sequence('xa_license_renewal_notice','id')) AS id`, { transaction, type: 'SELECT' as any },
      );
      const reference = `TOK-REN-${year}-${String(sequence[0].id).padStart(6, '0')}`;
      const savedSnapshot = { ...snapshot, business_reference: reference };
      const insertResult: any = await db.query(
        `INSERT INTO xa_license_renewal_notice (id,license_guid,tenant,idempotency_key,actor_guid,business_reference,intent_hash,snapshot)
         VALUES (:id,:license,:tenant,:key,:actor,:reference,:intentHash,CAST(:snapshot AS jsonb))
         ON CONFLICT (license_guid,idempotency_key) DO NOTHING RETURNING business_reference,snapshot,issued_at`,
        { replacements: { id: sequence[0].id, license: licenseGuid, tenant: license[0].tenant, key: idempotencyKey, actor: actorGuid, reference, intentHash, snapshot: JSON.stringify(savedSnapshot) }, transaction },
      );
      const inserted = Array.isArray(insertResult[0]) ? insertResult[0][0] : null;
      if (inserted) return inserted;
      const [rows] = await db.query<any>(
        'SELECT business_reference,snapshot,issued_at,intent_hash FROM xa_license_renewal_notice WHERE license_guid=:license AND idempotency_key=:key',
        { replacements: { license: licenseGuid, key: idempotencyKey }, transaction, type: 'SELECT' as any },
      );
      if (!rows.length) throw new Error('Issued notice could not be recovered');
      if (rows[0].intent_hash !== intentHash) throw new RenewalNoticeConflictError('Idempotency key conflicts with a different renewal notice intention');
      return rows[0];
    });
  }

  async latestNotice(licenseGuid: number) {
    const [rows] = await this.database().query<any>(
      'SELECT business_reference,snapshot,issued_at FROM xa_license_renewal_notice WHERE license_guid=:license ORDER BY id DESC LIMIT 1',
      { replacements: { license: licenseGuid }, type: 'SELECT' as any },
    );
    return rows[0] ?? null;
  }

  private database(): Sequelize {
    const db = this.connection ?? TableInitializer.getModel('xa_global_license').sequelize;
    if (!db) throw new Error('Master database connection unavailable');
    return db;
  }
}
