// Copies every PhD Tracker row from Supabase to Oracle (user PHD), then checks the copy.
// Supabase is only read, never changed. Re-running replaces Oracle rows with the Supabase ones.
//   node scripts/migrate-supabase-to-oracle.mjs            (reads .env.local)
//   node scripts/migrate-supabase-to-oracle.mjs --from export.json
//        a { programs: [...], scholarships: [...], ... } export instead of the live project
//        (e.g. made from a Supabase cluster dump), shaped as Supabase's API returns rows.
// Needs SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY and ORACLE_* (see oracle/schema.sql).
import oracledb from 'oracledb';
import { createClient } from '@supabase/supabase-js';
import { isDeepStrictEqual } from 'node:util';
import { readFileSync } from 'node:fs';

process.loadEnvFile('.env.local');
const e = process.env;
const TABLES = ['programs', 'scholarships', 'supervisors', 'referees'];

const fromIdx = process.argv.indexOf('--from');
const file = fromIdx > 0 ? JSON.parse(readFileSync(process.argv[fromIdx + 1], 'utf8')) : null;
const supa = file ? null : createClient(e.SUPABASE_URL || e.NEXT_PUBLIC_SUPABASE_URL, e.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const conn = await oracledb.getConnection({
  user: e.ORACLE_USER, password: e.ORACLE_PASSWORD, connectString: e.ORACLE_CONNECT_STRING,
  ...(e.ORACLE_WALLET_PEM ? { walletContent: e.ORACLE_WALLET_PEM.replace(/\\n/g, '\n'), walletPassword: e.ORACLE_WALLET_PASSWORD } : {}),
});

let ok = true;
for (const t of TABLES) {
  const { data, error } = file ? { data: file[t] ?? [], error: null } : await supa.from(t).select('*');
  if (error) throw new Error(`Supabase ${t}: ${error.message}`);
  for (const row of data) {
    await conn.execute(
      `merge into ${t} d using (select :id id from dual) s on (d.id = s.id)
       when matched then update set data = :data, updated_at = systimestamp
       when not matched then insert (id, data) values (:id, :data)`,
      { id: String(row.id), data: { val: row, type: oracledb.DB_TYPE_JSON } },
    );
  }
  await conn.commit();
  // Check: same ids, and every record identical field by field.
  const back = (await conn.execute(`select data from ${t}`, {}, { outFormat: oracledb.OUT_FORMAT_OBJECT })).rows.map(r => r.DATA);
  const byId = new Map(back.map(r => [r.id, r]));
  const missing = data.filter(r => !byId.has(String(r.id))).length;
  const different = data.filter(r => byId.has(String(r.id)) && !isDeepStrictEqual(JSON.parse(JSON.stringify(byId.get(String(r.id)))), JSON.parse(JSON.stringify(r)))).length;
  const extra = back.length - data.length;
  console.log(`${t.padEnd(13)} supabase ${String(data.length).padStart(4)}  oracle ${String(back.length).padStart(4)}  missing ${missing}  different ${different}${extra > 0 ? `  extra-in-oracle ${extra}` : ''}`);
  if (missing || different) ok = false;
}
await conn.close();
console.log(ok ? 'OK: every Supabase row is in Oracle, identical.' : 'MISMATCH: see the counts above.');
process.exitCode = ok ? 0 : 1;
