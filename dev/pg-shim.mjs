// Local stand-in for Supabase's API, backed by a real Postgres, for testing the database functions with the real game.
// Usage: node dev/pg-shim.mjs   (needs the `pg` package and a database loaded with dev/pg-stub.sql then schema.sql)
// Env: PGURL (default postgres://postgres@localhost:5433/t1), PORT (default 8124). Pair with dev/mock-supabase.js.
import http from 'node:http';
import pg from 'pg';
const pool = new pg.Pool({ connectionString: process.env.PGURL || 'postgres://postgres@localhost:5433/t1' });
const uid = u => '00000000-0000-0000-0000-00000000000' + String(u || '').replace(/\D/g, '');
async function as(u, fn) {
  const c = await pool.connect();
  try {
    await c.query('begin'); await c.query('set local role authenticated');
    await c.query("select set_config('request.jwt.claim.sub', $1, true)", [uid(u)]);
    const r = await fn(c); await c.query('commit'); return r;
  } catch (e) { await c.query('rollback'); throw e; } finally { c.release(); }
}
const body = q => new Promise(r => { let b = ''; q.on('data', d => b += d); q.on('end', () => r(b ? JSON.parse(b) : {})); });
http.createServer(async (q, s) => {
  s.setHeader('access-control-allow-origin', '*'); s.setHeader('access-control-allow-headers', '*');
  if (q.method == 'OPTIONS') return s.end();
  const u = new URL(q.url, 'http://x'), who = q.headers['x-as'];
  try {
    let out;
    if (u.pathname.startsWith('/rpc/')) {
      const fn = u.pathname.slice(5).replace(/\W/g, ''), a = await body(q), ks = Object.keys(a);
      const sql = `select to_jsonb(public.${fn}(${ks.map((k, i) => `${k} => $${i + 1}`).join(',')})) as r`;
      out = await as(who, c => c.query(sql, ks.map(k => a[k] !== null && typeof a[k] == 'object' ? JSON.stringify(a[k]) : a[k])).then(r => r.rows[0].r));
    } else if (u.pathname == '/games') {
      const id = u.searchParams.get('id');
      out = await as(who, c => c.query(`select * from public.games ${id ? 'where id = $1' : ''} order by updated_at desc limit 20`, id ? [id] : []).then(r => r.rows));
    } else if (u.pathname == '/sql') {  // test helper: run SQL as this user (to try snooping)
      const a = await body(q); out = await as(who, c => c.query(a.q).then(r => r.rows));
    }
    s.setHeader('content-type', 'application/json'); s.end(JSON.stringify({ data: out ?? null }));
  } catch (e) { s.setHeader('content-type', 'application/json'); s.end(JSON.stringify({ error: { message: e.message } })); }
}).listen(+process.env.PORT || 8124);
