SELECT pg_advisory_xact_lock(3702, 1);
-- Les FK exigent les PK historiques correspondantes. Toute incompatibilité annule le DDL.
CREATE TABLE IF NOT EXISTS public.tk_memo_reads (
                                                    id BIGSERIAL PRIMARY KEY,
                                                    memo_id INTEGER NOT NULL REFERENCES public.tk_memos(id) ON DELETE CASCADE ON UPDATE CASCADE,
    user_id INTEGER NOT NULL REFERENCES public.xa_users(id) ON DELETE CASCADE ON UPDATE CASCADE,
    read_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
ALTER TABLE public.tk_memo_reads ALTER COLUMN read_at SET DEFAULT CURRENT_TIMESTAMP;
DO $$
DECLARE n integer;
        spec record; old_fk record; child_col smallint; parent_col smallint; selected_fk text;
        seq text;
BEGIN
  IF EXISTS (SELECT FROM information_schema.columns WHERE table_schema='public' AND table_name='tk_memo_reads'
    AND column_name NOT IN ('id','memo_id','user_id','read_at') AND is_nullable='NO' AND column_default IS NULL) THEN
    RAISE EXCEPTION 'MEMOREADS_EXTRA_REQUIRED_COLUMN';
END IF;
  seq := pg_get_serial_sequence('public.tk_memo_reads','id');
  IF seq IS NULL OR NOT has_sequence_privilege(current_user,seq,'USAGE')
     OR NOT has_sequence_privilege(current_user,seq,'SELECT') THEN
    RAISE EXCEPTION 'MEMOREADS_SEQUENCE_REQUIRED';
END IF;
SELECT count(*) INTO n FROM information_schema.columns
WHERE table_schema='public' AND table_name='tk_memo_reads'
  AND is_nullable='NO' AND
    ((column_name='id' AND data_type='bigint' AND column_default LIKE 'nextval(%')
        OR (column_name IN ('memo_id','user_id') AND data_type='integer')
        OR (column_name='read_at' AND data_type='timestamp with time zone'
            AND column_default IN ('now()', 'CURRENT_TIMESTAMP')));
IF n <> 4 THEN RAISE EXCEPTION 'MEMOREADS_COLUMNS_INCOMPATIBLE'; END IF;
  IF NOT EXISTS (SELECT FROM pg_constraint WHERE conrelid='public.tk_memo_reads'::regclass
    AND contype='p' AND conkey=ARRAY[(SELECT attnum FROM pg_attribute
      WHERE attrelid='public.tk_memo_reads'::regclass AND attname='id')]::smallint[])
  THEN RAISE EXCEPTION 'MEMOREADS_PK_INCOMPATIBLE'; END IF;
  FOR spec IN SELECT * FROM (VALUES ('memo_id','public.tk_memos'),
      ('user_id','public.xa_users')) expected(column_name,parent_table)
  LOOP
    SELECT attnum INTO STRICT child_col FROM pg_attribute
       WHERE attrelid='public.tk_memo_reads'::regclass AND attname=spec.column_name;
    SELECT attnum INTO STRICT parent_col FROM pg_attribute
       WHERE attrelid=to_regclass(spec.parent_table) AND attname='id';
    SELECT c.conname INTO selected_fk FROM pg_constraint c WHERE c.conrelid='public.tk_memo_reads'::regclass
      AND c.contype='f' AND c.conkey=ARRAY[child_col] AND c.confrelid=to_regclass(spec.parent_table)
      AND c.confkey=ARRAY[parent_col] AND c.convalidated AND c.confdeltype='c' AND c.confupdtype='c'
      ORDER BY c.conname LIMIT 1;
    IF selected_fk IS NULL THEN
      selected_fk := 'toke_memo_reads_'||spec.column_name||'_fk';
      EXECUTE format('ALTER TABLE public.tk_memo_reads ADD CONSTRAINT %I FOREIGN KEY (%I)
        REFERENCES %s(id) ON DELETE CASCADE ON UPDATE CASCADE',
        selected_fk,spec.column_name,to_regclass(spec.parent_table));
    END IF;
    FOR old_fk IN SELECT conname FROM pg_constraint c
      WHERE c.conrelid='public.tk_memo_reads'::regclass AND c.contype='f' AND c.conkey=ARRAY[child_col]
      AND c.conname<>selected_fk
    LOOP
      EXECUTE format('ALTER TABLE public.tk_memo_reads DROP CONSTRAINT %I',old_fk.conname);
    END LOOP;
  END LOOP;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS uq_tk_memo_reads_memo_user ON public.tk_memo_reads(memo_id,user_id);
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_index i WHERE i.indexrelid=to_regclass('public.uq_tk_memo_reads_memo_user')
    AND i.indrelid='public.tk_memo_reads'::regclass AND i.indisunique AND i.indisvalid AND i.indisready
    AND i.indimmediate AND i.indpred IS NULL AND i.indexprs IS NULL AND i.indnkeyatts=2 AND i.indnatts=2
    AND i.indkey::text=(SELECT string_agg(attnum::text,' ' ORDER BY array_position(ARRAY['memo_id','user_id'],attname::text))
      FROM pg_attribute WHERE attrelid='public.tk_memo_reads'::regclass AND attname IN ('memo_id','user_id')))
  THEN RAISE EXCEPTION 'MEMOREADS_INDEX_INCOMPATIBLE'; END IF;
END $$;
DO $$
DECLARE runtime_name text;
        sequence_name regclass;
BEGIN
SELECT runtime_role INTO STRICT runtime_name
FROM public.tk_memo_b1_migrations WHERE version='b1-v1';
IF runtime_name = 'postgres' OR NOT EXISTS
     (SELECT FROM pg_roles WHERE rolname=runtime_name AND NOT rolsuper) THEN
    RAISE EXCEPTION 'MEMOREADS_RUNTIME_ROLE_REQUIRED';
END IF;
  sequence_name := pg_get_serial_sequence('public.tk_memo_reads','id')::regclass;
EXECUTE format('GRANT SELECT, INSERT, UPDATE ON public.tk_memo_reads TO %I',runtime_name);
EXECUTE format('GRANT USAGE, SELECT ON SEQUENCE %s TO %I',sequence_name,runtime_name);
END $$;
