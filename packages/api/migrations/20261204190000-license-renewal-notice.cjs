'use strict';

module.exports = {
  async up(q) {
    await q.sequelize.transaction(async transaction => {
      await q.sequelize.query(`
        CREATE TABLE public.xa_license_renewal_notice (
          id BIGSERIAL PRIMARY KEY,
          license_guid integer NOT NULL REFERENCES public.xa_global_license(guid),
          tenant integer NOT NULL,
          idempotency_key varchar(128) NOT NULL,
          actor_guid varchar(100) NOT NULL,
          business_reference varchar(32) NOT NULL UNIQUE,
          intent_hash varchar(64) NOT NULL,
          snapshot jsonb NOT NULL,
          issued_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
          UNIQUE (license_guid,idempotency_key)
        );
        CREATE INDEX ix_xa_renewal_notice_tenant ON public.xa_license_renewal_notice(tenant,issued_at DESC);
        CREATE FUNCTION public.prevent_renewal_notice_mutation() RETURNS trigger
        LANGUAGE plpgsql AS $f$ BEGIN RAISE EXCEPTION 'Issued renewal notices are immutable'; END $f$;
        CREATE TRIGGER trg_renewal_notice_immutable BEFORE UPDATE OR DELETE
        ON public.xa_license_renewal_notice FOR EACH ROW EXECUTE FUNCTION public.prevent_renewal_notice_mutation();
      `, { transaction });
    });
  },
  async down() {
    throw new Error('Issued renewal notices are immutable; forward migration required');
  },
};
