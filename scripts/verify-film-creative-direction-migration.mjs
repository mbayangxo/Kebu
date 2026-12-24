// Real, local, disposable-Postgres verification of
// supabase/migrations/20261224090000_studio_film_creative_direction.sql's
// triggers and RLS — exercised against the real applied schema, not asserted
// from reading the SQL. Requires a running server at KEBU_PG_URL (an admin/
// superuser connection string) with the migration already applied.
import pg from "pg";

const adminUrl = process.env.KEBU_PG_URL;
if (!adminUrl) throw new Error("Set KEBU_PG_URL to the disposable test database's admin connection string");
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
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  } finally {
    c.release();
  }
}

let passed = 0, failed = 0;
function ok(label, cond) {
  if (cond) { passed++; console.log("  ok -", label); }
  else { failed++; console.error("  FAIL -", label); }
}
async function expectError(label, fn, matcher) {
  try {
    await fn();
    ok(label, false);
  } catch (e) {
    ok(label, matcher ? matcher.test(String(e.message ?? e)) : true);
  }
}

async function main() {
  await pool.query(`INSERT INTO auth.users(id, email) VALUES ($1,'a@test'),($2,'b@test') ON CONFLICT DO NOTHING`, [OWNER_A, OWNER_B]);

  console.log("Hierarchy-level trigger guard:");
  const productionId = await asUser(OWNER_A, async (c) => {
    const { rows } = await c.query(
      `INSERT INTO studio_production_nodes (owner_id, level, title) VALUES ($1,'production','Test Film') RETURNING id`,
      [OWNER_A],
    );
    return rows[0].id;
  });
  ok("a root production node with no parent is created for real", !!productionId);

  await expectError(
    "a scene cannot be created with no parent",
    () => asUser(OWNER_A, (c) => c.query(`INSERT INTO studio_production_nodes (owner_id, level, title) VALUES ($1,'scene','Orphan scene')`, [OWNER_A])),
    /no parent/i,
  );

  const seasonId = await asUser(OWNER_A, async (c) => {
    const { rows } = await c.query(
      `INSERT INTO studio_production_nodes (owner_id, parent_id, level, title) VALUES ($1,$2,'season','Season 1') RETURNING id`,
      [OWNER_A, productionId],
    );
    return rows[0].id;
  });
  ok("a season under the production is created for real", !!seasonId);

  await expectError(
    "a shot cannot skip directly under a season (must go through episode, scene)",
    () => asUser(OWNER_A, (c) => c.query(`INSERT INTO studio_production_nodes (owner_id, parent_id, level, title) VALUES ($1,$2,'shot','Illegal shot')`, [OWNER_A, seasonId])),
    /may not be the child/i,
  );

  const episodeId = await asUser(OWNER_A, async (c) => {
    const { rows } = await c.query(`INSERT INTO studio_production_nodes (owner_id, parent_id, level, title) VALUES ($1,$2,'episode','Episode 1') RETURNING id`, [OWNER_A, seasonId]);
    return rows[0].id;
  });
  const sceneId = await asUser(OWNER_A, async (c) => {
    const { rows } = await c.query(`INSERT INTO studio_production_nodes (owner_id, parent_id, level, title) VALUES ($1,$2,'scene','Scene 1') RETURNING id`, [OWNER_A, episodeId]);
    return rows[0].id;
  });
  const shotId = await asUser(OWNER_A, async (c) => {
    const { rows } = await c.query(`INSERT INTO studio_production_nodes (owner_id, parent_id, level, title, visual_bible) VALUES ($1,$2,'shot','Shot 1',$3) RETURNING id`, [
      OWNER_A, sceneId, JSON.stringify({ lighting: { value: "golden hour", overridden: true } }),
    ]);
    return rows[0].id;
  });
  ok("the full production -> season -> episode -> scene -> shot chain is real", !!(episodeId && sceneId && shotId));

  console.log("Character / location scope guard:");
  const characterId = await asUser(OWNER_A, async (c) => {
    const { rows } = await c.query(`INSERT INTO studio_characters (owner_id, production_id, name, profile) VALUES ($1,$2,'Lead',$3) RETURNING id`, [
      OWNER_A, productionId, JSON.stringify({ signatureColors: ["#B84126"] }),
    ]);
    return rows[0].id;
  });
  ok("a character under the real production root is created for real", !!characterId);

  await expectError(
    "a character cannot reference a non-root node as its 'production'",
    () => asUser(OWNER_A, (c) => c.query(`INSERT INTO studio_characters (owner_id, production_id, name) VALUES ($1,$2,'Bad')`, [OWNER_A, sceneId])),
    /hierarchy root/i,
  );

  const assignmentId = await asUser(OWNER_A, async (c) => {
    const { rows } = await c.query(`INSERT INTO studio_character_assignments (node_id, character_id, styling_override) VALUES ($1,$2,$3) RETURNING id`, [
      shotId, characterId, JSON.stringify({ wardrobe: "red coat" }),
    ]);
    return rows[0].id;
  });
  ok("assigning the character's per-shot styling override works for real", !!assignmentId);

  const otherProductionId = await asUser(OWNER_A, async (c) => {
    const { rows } = await c.query(`INSERT INTO studio_production_nodes (owner_id, level, title) VALUES ($1,'production','Other Film') RETURNING id`, [OWNER_A]);
    return rows[0].id;
  });
  const otherCharacterId = await asUser(OWNER_A, async (c) => {
    const { rows } = await c.query(`INSERT INTO studio_characters (owner_id, production_id, name) VALUES ($1,$2,'Stranger character') RETURNING id`, [OWNER_A, otherProductionId]);
    return rows[0].id;
  });
  await expectError(
    "a character from a different production cannot be assigned to this shot",
    () => asUser(OWNER_A, (c) => c.query(`INSERT INTO studio_character_assignments (node_id, character_id) VALUES ($1,$2)`, [shotId, otherCharacterId])),
    /same production/i,
  );

  console.log("Row Level Security — a stranger cannot read or write another owner's production:");
  const strangerRead = await asUser(OWNER_B, async (c) => {
    const { rows } = await c.query(`SELECT id FROM studio_production_nodes WHERE id = $1`, [productionId]);
    return rows.length;
  });
  ok("a stranger's SELECT of another owner's production node returns zero rows (RLS, not a 403)", strangerRead === 0);

  await expectError(
    "a stranger cannot insert a child node under another owner's production (RLS insert policy)",
    () => asUser(OWNER_B, (c) => c.query(`INSERT INTO studio_production_nodes (owner_id, parent_id, level, title) VALUES ($1,$2,'season','Hostile season')`, [OWNER_B, productionId])),
  );

  const ownerOwnRead = await asUser(OWNER_A, async (c) => {
    const { rows } = await c.query(`SELECT id, visual_bible FROM studio_production_nodes WHERE id = $1`, [shotId]);
    return rows[0];
  });
  ok("the real owner reads their own shot with its real Visual Bible override intact", ownerOwnRead?.visual_bible?.lighting?.value === "golden hour");

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exitCode = 1;
}

main().finally(() => pool.end());
