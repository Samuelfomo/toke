import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { QueryTypes, Sequelize, type Transaction } from 'sequelize';

export interface TenantMigrationTarget {
  database: string;
  username: string;
  host: string;
  port: number;
}

const writer = 'public.toke_b1_write_memo(uuid,text,text,text,integer,text,bigint,jsonb,integer)';
const media = 'public.toke_b1_memo_media_version()';
const asset = (name: string) =>
  readFile(new URL(`../../migrations/tenant/${name}.sql`, import.meta.url), 'utf8');

type Query = <T extends object>(sql: string, bind?: Record<string, string>) => Promise<T[]>;
type Migration = {
  id: string;
  source: string;
  verify?: () => Promise<boolean>;
};

function functionBody(source: string, fn: string): string {
  const declaration = source.indexOf(`FUNCTION public.${fn}(`);
  if (declaration < 0) throw new Error('TENANT_MIGRATION_FUNCTION_SOURCE_MISSING');
  const body = /AS \$\$([\s\S]*?)\$\$;/.exec(source.slice(declaration))?.[1]?.trim();
  if (!body) throw new Error('TENANT_MIGRATION_FUNCTION_SOURCE_INVALID');
  return body;
}

async function catalogFunction(query: Query, signature: string) {
  const [fn] = await query<{ body: string; security: boolean; result: string; settings: string[];
    execution: boolean; restricted: boolean; owner: boolean; immutable: boolean; language: string }>(
    `SELECT prosrc AS body, prosecdef AS security, prorettype::regtype::text AS result,
       proconfig AS settings, has_function_privilege(current_setting('toke.migration.runtime_role'),p.oid,'EXECUTE') AS execution,
       NOT EXISTS (SELECT FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
         WHERE a.privilege_type='EXECUTE' AND a.grantee<>p.proowner
           AND (a.grantee IS DISTINCT FROM (SELECT oid FROM pg_roles WHERE rolname=current_setting('toke.migration.runtime_role'))
             OR a.is_grantable)) AS restricted,
       r.rolsuper AS owner, p.provolatile='i' AS immutable, l.lanname AS language
     FROM pg_proc p JOIN pg_roles r ON r.oid=p.proowner JOIN pg_language l ON l.oid=p.prolang
     WHERE p.oid=to_regprocedure($signature)`, { signature },
  );
  return fn;
}

async function writerConstraints(query: Query, source: string, db: Sequelize, transaction: Transaction) {
  const actions = /CHECK \(action IN([\s\S]*?)\);/.exec(source)?.[0];
  const events = /CHECK \(event_type IN([\s\S]*?)\);/.exec(source)?.[0];
  if (!actions || !events) throw new Error('TENANT_MIGRATION_CHECK_SOURCE_INVALID');
  await db.query(`CREATE TEMP TABLE toke_expected_memo_checks(action text, event_type text,
    CONSTRAINT tk_memo_commands_action_check ${actions.slice(0, -1)},
    CONSTRAINT tk_memo_events_event_type_check ${events.slice(0, -1)}) ON COMMIT DROP`, { transaction });
  const [row] = await query<{ valid: boolean }>(`SELECT count(*)=2 AND coalesce(bool_and(actual.convalidated
    AND pg_get_constraintdef(actual.oid)=pg_get_constraintdef(expected.oid)),false) AS valid
    FROM pg_constraint actual JOIN pg_constraint expected ON expected.conname=actual.conname
    WHERE expected.conrelid='pg_temp.toke_expected_memo_checks'::regclass
      AND ((actual.conrelid='public.tk_memo_commands'::regclass AND actual.conname='tk_memo_commands_action_check')
        OR (actual.conrelid='public.tk_memo_events'::regclass AND actual.conname='tk_memo_events_event_type_check'))`);
  await db.query('DROP TABLE pg_temp.toke_expected_memo_checks', { transaction });
  return row?.valid === true;
}

async function receiptsReady(query: Query) {
  const [row] = await query<{ ready: boolean }>(`SELECT to_regclass('public.tk_memo_reads') IS NOT NULL
    AND EXISTS (SELECT FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid
      WHERE c.oid=to_regclass('public.uq_tk_memo_reads_memo_user') AND i.indisunique AND i.indisvalid
      AND i.indisready AND i.indimmediate AND i.indrelid=to_regclass('public.tk_memo_reads')
      AND i.indpred IS NULL AND i.indexprs IS NULL AND i.indnatts=2
      AND i.indkey::text=(SELECT string_agg(attnum::text,' ' ORDER BY attname)
        FROM pg_attribute WHERE attrelid=i.indrelid AND attname IN ('memo_id','user_id')))
    AND (SELECT count(*)=4 FROM information_schema.columns
      WHERE table_schema='public' AND table_name='tk_memo_reads' AND is_nullable='NO'
        AND ((column_name='id' AND data_type='bigint' AND column_default LIKE 'nextval(%')
          OR column_name IN ('memo_id','user_id') AND data_type='integer'
          OR column_name='read_at' AND data_type='timestamp with time zone'
            AND column_default IN ('now()','CURRENT_TIMESTAMP')))
    AND NOT EXISTS (SELECT FROM information_schema.columns WHERE table_schema='public' AND table_name='tk_memo_reads'
      AND column_name NOT IN ('id','memo_id','user_id','read_at') AND is_nullable='NO' AND column_default IS NULL)
    AND EXISTS (SELECT FROM pg_constraint c JOIN pg_attribute a ON a.attrelid=c.conrelid AND a.attname='id'
      WHERE c.conrelid=to_regclass('public.tk_memo_reads') AND c.contype='p' AND c.conkey=ARRAY[a.attnum])
    AND (SELECT count(*)=2 FROM (VALUES ('memo_id','public.tk_memos'),('user_id','public.xa_users')) s(col,parent)
      WHERE (SELECT count(*) FROM pg_constraint c JOIN pg_attribute a ON a.attrelid=c.conrelid AND a.attname=s.col
        WHERE c.conrelid=to_regclass('public.tk_memo_reads') AND c.contype='f' AND c.conkey=ARRAY[a.attnum])=1
      AND EXISTS (SELECT FROM pg_constraint c JOIN pg_attribute a ON a.attrelid=c.conrelid AND a.attname=s.col
        JOIN pg_attribute p ON p.attrelid=c.confrelid AND p.attname='id'
        WHERE c.conrelid=to_regclass('public.tk_memo_reads') AND c.contype='f' AND c.conkey=ARRAY[a.attnum]
          AND c.confrelid=to_regclass(s.parent) AND c.confkey=ARRAY[p.attnum] AND c.convalidated
          AND c.confdeltype='c' AND c.confupdtype='c'))
    AND has_table_privilege(current_setting('toke.migration.runtime_role'),to_regclass('public.tk_memo_reads'),'SELECT')
    AND has_table_privilege(current_setting('toke.migration.runtime_role'),to_regclass('public.tk_memo_reads'),'INSERT')
    AND has_table_privilege(current_setting('toke.migration.runtime_role'),to_regclass('public.tk_memo_reads'),'UPDATE')
    AND CASE WHEN to_regclass('public.tk_memo_reads') IS NULL THEN false ELSE
      has_sequence_privilege(current_setting('toke.migration.runtime_role'),pg_get_serial_sequence('public.tk_memo_reads','id'),'USAGE')
      AND has_sequence_privilege(current_setting('toke.migration.runtime_role'),pg_get_serial_sequence('public.tk_memo_reads','id'),'SELECT')
    END AS ready`);
  return row?.ready === true;
}

async function migrations(query: Query, db: Sequelize, transaction: Transaction): Promise<Migration[]> {
  const ids = ['001-memo-foundations', '002-memo-writes', '003-memo-reads', '004-memo-media'];
  const [foundation, writes, reads, mediaSource] = await Promise.all(ids.map(asset));
  const baseWriter = functionBody(writes!, 'toke_b1_write_memo');
  const mediaWriter = functionBody(mediaSource!, 'toke_b1_write_memo');
  const marker = functionBody(mediaSource!, 'toke_b1_memo_media_version');
  async function verifyWriter(expected: string[], allowMissing: boolean) {
    const fn = await catalogFunction(query, writer);
    if (!fn && allowMissing) return false;
    if (!fn || !fn.security || !fn.owner || !fn.execution || !fn.restricted || fn.language !== 'plpgsql' ||
      fn.result !== 'jsonb' || fn.settings?.join() !== 'search_path=pg_catalog' ||
      ![baseWriter, mediaWriter].includes(fn.body.trim())) throw new Error('MEMO_WRITER_SCHEMA_DRIFT');
    if (!await writerConstraints(query, writes!, db, transaction)) throw new Error('MEMO_WRITER_CHECK_DRIFT');
    return expected.includes(fn.body.trim());
  }
  return [
    { id: ids[0]!, source: foundation! }, // B1 installer verifies its catalog manifest on adoption and reruns.
    { id: ids[1]!, source: writes!, verify: () => verifyWriter([baseWriter, mediaWriter], true) },
    { id: ids[2]!, source: reads!, verify: () => receiptsReady(query) },
    { id: ids[3]!, source: mediaSource!, verify: async () => {
      const ready = await verifyWriter([mediaWriter], false);
      const fn = await catalogFunction(query, media);
      if (!fn) return false;
      if (!ready || fn.body.trim() !== marker || fn.security || !fn.owner || !fn.immutable || fn.language !== 'sql' ||
        fn.result !== 'integer' || fn.settings?.join() !== 'search_path=pg_catalog') throw new Error('MEMO_MEDIA_SCHEMA_DRIFT');
      return true;
    } },
  ];
}

export class TenantMigrationError extends Error {
  constructor(readonly step: string, readonly reason: string) {
    super(`TENANT_MIGRATION_FAILED: ${step}: ${reason}`);
  }
}

function safeMigrationDiagnostic(value: unknown, target: TenantMigrationTarget, account: string): string {
  let text = String(value ?? '');
  for (const secret of [process.env.DB_SUPERPASS, account, target.username, target.database, target.host]) {
    if (secret) text = text.split(secret).join('[redacted]');
  }
  return text.replace(/(password|pwd|secret|api[_-]?key|token)(\s*[=:]\s*)([^\s,;]+)/gi, '$1$2[redacted]')
    .replace(/(postgres(?:ql)?:\/\/)[^\s/@]+:[^\s/@]+@/gi, '$1[redacted]@');
}

/** Only called by Master provisioning or operational tenant synchronization. */
export async function migrateTenant(target: TenantMigrationTarget, prepare?: () => Promise<void>) {
  let step = 'connection';
  const account = process.env.DB_SUPERUSER;
  const password = process.env.DB_SUPERPASS;
  if (!account || !password || account === target.username)
    throw new TenantMigrationError(step, 'TENANT_MIGRATION_IDENTITY_REQUIRED');
  const db = new Sequelize(target.database, account, password, {
    host: target.host, port: target.port, dialect: 'postgres', logging: false, pool: { max: 1, min: 0 },
  });
  try {
    await db.transaction(async transaction => {
      const query: Query = (sql, bind) => db.query(sql, { bind, transaction, type: QueryTypes.SELECT });
      const run = (sql: string) => db.query(sql, { transaction });
      await run("SET LOCAL lock_timeout='30s'; SET LOCAL statement_timeout='90s'; SET LOCAL search_path=pg_catalog");
      const [identity] = await query<{ valid: boolean }>(`SELECT current_database()=$database
        AND EXISTS (SELECT FROM pg_roles WHERE rolname=current_user AND rolsuper)
        AND EXISTS (SELECT FROM pg_roles WHERE rolname=$runtime AND rolcanlogin
          AND NOT (rolsuper OR rolcreaterole OR rolcreatedb OR rolbypassrls)) AS valid`,
      { database: target.database, runtime: target.username });
      if (!identity?.valid) throw new Error('TENANT_MIGRATION_ROLE_OR_DATABASE_INVALID');
      await query('SELECT pg_advisory_xact_lock(3703,1)');
      step = 'bootstrap';
      await prepare?.();
      step = 'ledger.config';
      await query(`SELECT set_config('toke.migration.expected_database',$database,true),
        set_config('toke.migration.expected_role',current_user,true),
        set_config('toke.migration.runtime_role',$runtime,true)`,
      { database: target.database, runtime: target.username });
      step = 'ledger.create';
      await run(`CREATE TABLE IF NOT EXISTS public.toke_tenant_schema_migrations (
        id text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())`);
      step = 'ledger.verify_owner_and_privileges';
      const [ledger] = await query<{ safe: boolean }>(`SELECT r.rolsuper AS safe
        FROM pg_class c JOIN pg_roles r ON r.oid=c.relowner
        WHERE c.oid='public.toke_tenant_schema_migrations'::regclass AND c.relkind='r'
          AND NOT has_table_privilege($runtime,c.oid,'INSERT,UPDATE,DELETE,TRUNCATE')`, { runtime: target.username });
      if (!ledger?.safe) throw new Error('TENANT_MIGRATION_LEDGER_UNSAFE');
      step = 'ledger.read';
      const applied = new Map((await query<{ id: string; checksum: string }>(
        'SELECT id,checksum FROM public.toke_tenant_schema_migrations',
      )).map(row => [row.id, row.checksum]));
      step = 'ledger.load_migrations';
      const pendingMigrations = await migrations(query, db, transaction);
      step = 'ledger';
      for (const migration of pendingMigrations) {
        step = migration.id;
        const checksum = createHash('sha256').update(migration.source).digest('hex');
        if (applied.has(step) && applied.get(step) !== checksum) throw new Error('TENANT_MIGRATION_CHECKSUM_MISMATCH');
        if (!migration.verify) await run(migration.source);
        else if (!await migration.verify()) {
          if (applied.has(step)) throw new Error('TENANT_MIGRATION_SCHEMA_DRIFT');
          await run(migration.source);
          if (!await migration.verify()) throw new Error('TENANT_MIGRATION_VERIFICATION_FAILED');
        }
        if (!applied.has(step)) {
          step = `ledger.write:${migration.id}`;
          await db.query(
            'INSERT INTO public.toke_tenant_schema_migrations(id,checksum) VALUES ($id,$checksum)',
            { bind: { id: migration.id, checksum }, transaction },
          );
        }
      }
    });
  } catch (error) {
    const failure = error as {
      name?: string; message?: string; stack?: string; code?: string;
      parent?: { message?: string; code?: string }; original?: { message?: string; code?: string };
      cause?: { message?: string; code?: string };
    };
    const nested = [failure, failure.parent, failure.original, failure.cause].filter(Boolean) as Array<{
      message?: string; code?: string;
    }>;
    const safe = (value: unknown) => safeMigrationDiagnostic(value, target, account);
    const stack = failure.stack?.split('\n').slice(0, 10).map(safe).join('\n');
    console.error('[tenant-migration] failed', {
      step,
      errorType: safe(failure.name ?? typeof error),
      message: safe(failure.parent?.message ?? failure.original?.message ?? failure.cause?.message ?? failure.message),
      codes: {
        code: safe(failure.code), parentCode: safe(failure.parent?.code),
        originalCode: safe(failure.original?.code), causeCode: safe(failure.cause?.code),
      },
      nestedMessages: nested.map(item => safe(item.message)),
      stack,
    });
    const message = failure.parent?.message ?? failure.original?.message ?? failure.cause?.message ?? failure.message ?? '';
    const code = failure.code ?? failure.parent?.code ?? failure.original?.code ?? failure.cause?.code;
    throw new TenantMigrationError(step, /^[A-Z0-9_]+$/.test(message) ? message : code ?? 'UNKNOWN');
  } finally {
    await db.close();
  }
}
