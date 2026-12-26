// Real, local, disposable-Postgres verification of
// supabase/migrations/20261224100000_studio_creative_director.sql's RLS.
import pg from "pg";

const adminUrl = process.env.KEBU_PG_URL;
if (!adminUrl) throw new Error("Set KEBU_PG_URL");
const pool = new pg.Pool({ connectionString: adminUrl, max: 4 });

const OWNER_A = "11111111-1111-4111-8111-111111111111";
const OWNER_B = "22222222-2222-4222-8222-222222222222";

async function asUser(userId, fn) {
  const c = await pool.connect();
  try {
    await c.query("BEGIN");
    await c.query("SET LOCAL ROLE authenticated");
    await c.query(`SELECT set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claim.role', 'authenticated', true)`, [userId]);
    const out = await fn(c);
    await c.query("COMMIT");
    return out;
  } catch (e) { await c.query("ROLLBACK"); throw e; } finally { c.release(); }
}

let passed = 0, failed = 0;
function ok(label, cond) { if (cond) { passed++; console.log("  ok -", label); } else { failed++; console.error("  FAIL -", label); } }

async function main() {
  await pool.query(`INSERT INTO auth.users(id, email) VALUES ($1,'a@test'),($2,'b@test') ON CONFLICT DO NOTHING`, [OWNER_A, OWNER_B]);

  const boardId = await asUser(OWNER_A, async (c) => {
    const { rows } = await c.query(
      `INSERT INTO studio_creative_director_boards (owner_id, title, items) VALUES ($1,'Harbour film board',$2) RETURNING id`,
      [OWNER_A, JSON.stringify([{ kind: "reference", source: "upload", mediaUrl: "/x.jpg" }])],
    );
    return rows[0].id;
  });
  ok("a real board with a real reference item is created", !!boardId);

  const ownRead = await asUser(OWNER_A, async (c) => {
    const { rows } = await c.query(`SELECT items FROM studio_creative_director_boards WHERE id = $1`, [boardId]);
    return rows[0]?.items;
  });
  ok("the owner reads their own board's real items intact", Array.isArray(ownRead) && ownRead[0]?.mediaUrl === "/x.jpg");

  const strangerRead = await asUser(OWNER_B, async (c) => {
    const { rows } = await c.query(`SELECT id FROM studio_creative_director_boards WHERE id = $1`, [boardId]);
    return rows.length;
  });
  ok("a stranger's SELECT returns zero rows (RLS)", strangerRead === 0);

  const hijackRowCount = await asUser(OWNER_B, async (c) => {
    const r = await c.query(`UPDATE studio_creative_director_boards SET title = 'hijacked' WHERE id = $1`, [boardId]);
    return r.rowCount;
  });
  ok("a stranger's UPDATE of another owner's board matches zero rows (RLS silently filters it)", hijackRowCount === 0);
  const titleAfter = await asUser(OWNER_A, async (c) => (await c.query(`SELECT title FROM studio_creative_director_boards WHERE id = $1`, [boardId])).rows[0]?.title);
  ok("the real title is genuinely unchanged after the attempted hijack", titleAfter === "Harbour film board");

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exitCode = 1;
}
main().finally(() => pool.end());
