import 'server-only';
import oracledb from 'oracledb';
import type { AppData, TableName } from '@/lib/types';

export const TABLES: TableName[] = ['programs', 'scholarships', 'supervisors', 'referees'];
type Row = Record<string, unknown>;

// Oracle Autonomous Database 23ai (the ClipDeck database, user PHD), over the thin driver:
// no Instant Client, works on Vercel. Each table is (id, data JSON): a record is stored whole,
// so arrays, booleans, nested lists and '' come back exactly as written (Oracle would turn ''
// in a VARCHAR2 column into NULL). Schema: oracle/schema.sql.
oracledb.connectionClass = 'PHD'; // DRCP: reuse pooled sessions across serverless instances
let pool: Promise<oracledb.Pool> | null = null;

function configured() {
  const e = process.env;
  return !!(e.ORACLE_USER && e.ORACLE_PASSWORD && e.ORACLE_CONNECT_STRING);
}

function getPool() {
  if (!pool) {
    const e = process.env;
    const created = oracledb.createPool({
      // DRCP (server=pooled): the free tier caps the database at 30 sessions, shared with ClipDeck.
      user: e.ORACLE_USER, password: e.ORACLE_PASSWORD,
      connectString: e.ORACLE_CONNECT_STRING!.replace(/\(connect_data=(?!\(server=)/i, '(connect_data=(server=pooled)'),
      // mTLS wallet: ewallet.pem contents (newlines may be stored as \n) and the wallet password.
      ...(e.ORACLE_WALLET_PEM ? { walletContent: e.ORACLE_WALLET_PEM.replace(/\\n/g, '\n'), walletPassword: e.ORACLE_WALLET_PASSWORD } : {}),
      // Vercel freezes functions between requests, so idle connections can't close themselves:
      // keep at most 2 per instance and ping before use to skip ones the database has dropped.
      poolMin: 0, poolMax: 2, poolTimeout: 30, poolPingInterval: 0, poolPingTimeout: 3000, queueTimeout: 15000,
      connectTimeout: 15, transportConnectTimeout: 10, expireTime: 1,
    });
    created.catch(() => { pool = null; }); // retry on the next request instead of caching the failure
    pool = created;
  }
  return pool;
}

// The socket died before or while sending: the statement never ran, so one retry on a fresh connection is safe.
const BROKEN = /^NJS-(500|501|521)\b|^ORA-0311[34]\b|^DPI-1080\b/;

/** Runs `work` on one connection (one transaction), committing at the end. */
async function withConn<T>(work: (c: oracledb.Connection) => Promise<T>, retry = true): Promise<T> {
  const conn = await (await getPool()).getConnection();
  conn.callTimeout = 25_000; // a hung socket errors out instead of holding a pool slot forever
  try {
    const out = await work(conn);
    await conn.commit();
    await conn.close();
    return out;
  } catch (e) {
    await conn.close({ drop: true }).catch(() => {}); // never return a possibly broken connection to the pool
    if (retry && BROKEN.test((e as Error).message ?? '')) return withConn(work, false);
    throw e;
  }
}

const json = (v: Row) => ({ val: v, type: oracledb.DB_TYPE_JSON });
// Table names come only from TABLES, never from a request.
const tableName = (t: TableName) => { if (!TABLES.includes(t)) throw new Error('Unknown table'); return t; };

export const usingSampleData = () => !configured() && process.env.NODE_ENV === 'development';

function requireDb() {
  if (configured()) return true;
  if (process.env.NODE_ENV === 'development') return false; // dev-only sample data, below
  throw new Error('ORACLE_USER, ORACLE_PASSWORD and ORACLE_CONNECT_STRING must be set');
}

// Dev without credentials: an in-memory copy of the seed files, reset when the dev server restarts.
const g = globalThis as unknown as { __phdSample?: AppData };
async function sample(): Promise<AppData> {
  if (!g.__phdSample) {
    const [{ seedPrograms }, { seedScholarships }, { seedSupervisors }] = await Promise.all([
      import('@/lib/data/programs'), import('@/lib/data/scholarships'), import('@/lib/data/supervisors'),
    ]);
    g.__phdSample = structuredClone({ programs: seedPrograms, scholarships: seedScholarships, supervisors: seedSupervisors, referees: [] });
  }
  return g.__phdSample;
}

/** Defaults for fields added by later migrations, so older rows still render. */
function normalise(data: AppData): AppData {
  return {
    programs: data.programs.map(p => ({ ...p, notes: p.notes ?? '', documents: p.documents ?? [], supervisors: p.supervisors ?? [], lastVerified: p.lastVerified ?? null, country: p.country ?? 'Canada', englishTest: p.englishTest ?? 'Unknown', lettersNeeded: p.lettersNeeded ?? 3 })),
    scholarships: data.scholarships.map(s => ({ ...s, notes: s.notes ?? '', country: s.country ?? 'Canada', provinces: s.provinces ?? [], discontinued: s.discontinued ?? false, lastVerified: s.lastVerified ?? null })),
    supervisors: data.supervisors.map(s => ({ ...s, notes: s.notes ?? '', contactedAt: s.contactedAt ?? null, followUpAt: s.followUpAt ?? null, respondedAt: s.respondedAt ?? null })),
    referees: data.referees.map(r => ({ ...r, requests: r.requests ?? [] })),
  };
}

export async function loadAll(): Promise<AppData> {
  if (!requireDb()) return normalise(await sample());
  const out = await withConn(async c => {
    const lists = {} as Record<TableName, unknown[]>;
    for (const t of TABLES) {
      const r = await c.execute<{ DATA: Row }>(`select data from ${tableName(t)}`, {}, { outFormat: oracledb.OUT_FORMAT_OBJECT });
      lists[t] = (r.rows ?? []).map(x => x.DATA);
    }
    return lists;
  });
  return normalise(out as unknown as AppData);
}

export async function insertRow(table: TableName, row: Row) {
  if (!requireDb()) {
    const list = (await sample())[table] as unknown as Row[];
    if (list.some(r => r.id === row.id)) throw new Error('A record with this id already exists');
    list.push(row);
    return;
  }
  try {
    await withConn(c => c.execute(`insert into ${tableName(table)} (id, data) values (:id, :data)`, { id: String(row.id), data: json(row) }));
  } catch (e) {
    if (/^ORA-00001\b/.test((e as Error).message)) throw new Error('A record with this id already exists');
    throw e;
  }
}

export async function updateRow(table: TableName, id: string, patch: Row) {
  if (!requireDb()) {
    const r = ((await sample())[table] as unknown as Row[]).find(x => x.id === id);
    if (!r) throw new Error('Record not found');
    Object.assign(r, patch);
    return;
  }
  // Read, merge and write in one transaction (row locked), so two saves can't lose each other's fields.
  await withConn(async c => {
    const t = tableName(table);
    const r = await c.execute<{ DATA: Row }>(`select data from ${t} where id = :id for update`, { id }, { outFormat: oracledb.OUT_FORMAT_OBJECT });
    const current = r.rows?.[0]?.DATA;
    if (!current) throw new Error('Record not found');
    await c.execute(`update ${t} set data = :data, updated_at = systimestamp where id = :id`, { id, data: json({ ...current, ...patch, id }) });
  });
}

export async function deleteRow(table: TableName, id: string) {
  if (!requireDb()) {
    const s = await sample();
    (s[table] as unknown as Row[]) = (s[table] as unknown as Row[]).filter(x => x.id !== id);
    return;
  }
  await withConn(c => c.execute(`delete from ${tableName(table)} where id = :id`, { id }));
}
