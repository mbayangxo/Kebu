import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  applyMediaGenerationRollout,
  createCreativeGenerationMediaTestDb,
  dropCreativeGenerationMediaTestDb,
  isLocalPgReachable,
  type Db,
} from "./db/creative-generation-media-local-pg";

let db: Db | null = null;
const owner = "00000000-0000-0000-0000-000000000001";
const outsider = "00000000-0000-0000-0000-000000000002";
let businessId: string;

const sampleRequest = (overrides: Record<string, unknown> = {}) => ({
  capability: "text-to-image",
  businessId: "", // filled in per test once businessId is known
  projectId: "00000000-0000-0000-0000-0000000000aa",
  requestKey: "a-stable-idempotency-key-1234",
  prompt: "A bright orange logo mark",
  sourceAssetIds: [],
  maxCostCents: 500,
  ...overrides,
});

async function seed() {
  await db!.pool.query(`INSERT INTO auth.users (id) VALUES ($1), ($2) ON CONFLICT DO NOTHING`, [owner, outsider]);
  const { rows } = await db!.pool.query(`INSERT INTO public.businesses (created_by) VALUES ($1) RETURNING id`, [owner]);
  businessId = rows[0].id;
  await db!.pool.query(
    `INSERT INTO public.business_members (business_id, user_id, role, status) VALUES ($1,$2,'founder','active')`,
    [businessId, owner],
  );
}

describe("creative_generation_runs media-job rollout", () => {
  beforeAll(async () => {
    if (!(await isLocalPgReachable())) return;
    db = await createCreativeGenerationMediaTestDb();
  });
  afterAll(async () => {
    if (db) await dropCreativeGenerationMediaTestDb(db);
  });
  beforeEach(async (ctx) => {
    if (!db) {
      ctx.skip();
      return;
    }
    await db.pool.query(
      `TRUNCATE public.creative_generation_runs, public.account_ai_usage_events, public.business_members, public.businesses, public.projects, auth.users CASCADE`,
    );
    await seed();
  });

  it("confirms the gap exists before the rollout: target_kind 'media' is rejected by the original CHECK", async () => {
    await expect(
      db!.pool.query(
        `INSERT INTO public.creative_generation_runs (actor_id, target_kind, target_id, request_key, data) VALUES ($1,'media',$2,gen_random_uuid(),'{}'::jsonb)`,
        [owner, businessId],
      ),
    ).rejects.toThrow(/target_kind/);
  });

  describe("after applying the rollout", () => {
    beforeEach(async () => {
      await applyMediaGenerationRollout(db!);
    });

    it("reserves a new job for an active business member", async () => {
      const req = sampleRequest({ businessId });
      const { rows } = await db!.pool.query(
        `SELECT * FROM public.reserve_creative_generation_media($1,$2,$3,$4::jsonb)`,
        [owner, businessId, "openai-test", JSON.stringify(req)],
      );
      expect(rows).toHaveLength(1);
      expect(rows[0].state).toBe("reserved");
      expect(rows[0].target_kind).toBe("media");
      expect(rows[0].target_id).toBe(businessId);
      expect(rows[0].data.reservedCents).toBe(500);
    });

    it("is idempotent: the same actor + requestKey returns the same job, not a second reservation", async () => {
      const req = sampleRequest({ businessId });
      const first = await db!.pool.query(
        `SELECT * FROM public.reserve_creative_generation_media($1,$2,$3,$4::jsonb)`,
        [owner, businessId, "openai-test", JSON.stringify(req)],
      );
      const second = await db!.pool.query(
        `SELECT * FROM public.reserve_creative_generation_media($1,$2,$3,$4::jsonb)`,
        [owner, businessId, "openai-test", JSON.stringify(req)],
      );
      expect(second.rows[0].id).toBe(first.rows[0].id);
      const count = await db!.pool.query(`SELECT count(*) FROM public.creative_generation_runs`);
      expect(Number(count.rows[0].count)).toBe(1);
    });

    it("rejects reusing the same requestKey for a materially different request", async () => {
      const req = sampleRequest({ businessId });
      await db!.pool.query(
        `SELECT * FROM public.reserve_creative_generation_media($1,$2,$3,$4::jsonb)`,
        [owner, businessId, "openai-test", JSON.stringify(req)],
      );
      const differentPrompt = sampleRequest({ businessId, prompt: "A completely different prompt" });
      await expect(
        db!.pool.query(
          `SELECT * FROM public.reserve_creative_generation_media($1,$2,$3,$4::jsonb)`,
          [owner, businessId, "openai-test", JSON.stringify(differentPrompt)],
        ),
      ).rejects.toThrow(/different request/);
    });

    it("refuses an actor who is not an active member of the target business", async () => {
      const req = sampleRequest({ businessId });
      await expect(
        db!.pool.query(
          `SELECT * FROM public.reserve_creative_generation_media($1,$2,$3,$4::jsonb)`,
          [outsider, businessId, "openai-test", JSON.stringify(req)],
        ),
      ).rejects.toThrow(/Target unavailable/);
    });

    it("builder/studio target_kind rows are completely unaffected by the widened CHECK", async () => {
      const proj = await db!.pool.query(
        `INSERT INTO public.projects (owner_id, document_schema_version) VALUES ($1,'kcd-1') RETURNING id`,
        [owner],
      );
      const { rows } = await db!.pool.query(
        `INSERT INTO public.creative_generation_runs (actor_id, target_kind, target_id, request_key, data)
         VALUES ($1,'builder',$2,gen_random_uuid(),'{}'::jsonb) RETURNING state, target_kind`,
        [owner, proj.rows[0].id],
      );
      expect(rows[0].state).toBe("queued");
      expect(rows[0].target_kind).toBe("builder");
    });

    describe("receipt / completion lifecycle", () => {
      async function reserveJob() {
        const req = sampleRequest({ businessId });
        const { rows } = await db!.pool.query(
          `SELECT * FROM public.reserve_creative_generation_media($1,$2,$3,$4::jsonb)`,
          [owner, businessId, "openai-test", JSON.stringify(req)],
        );
        return rows[0] as { id: string };
      }

      it("attaches a provider receipt and transitions to the receipt's state", async () => {
        const job = await reserveJob();
        const { rows } = await db!.pool.query(
          `SELECT * FROM public.attach_creative_generation_media_receipt($1,$2,$3,$4)`,
          [job.id, owner, "provider-job-abc", "running"],
        );
        expect(rows[0].state).toBe("running");
        expect(rows[0].data.providerJobId).toBe("provider-job-abc");
      });

      it("refuses a receipt once the job has already left reserved/submission_uncertain", async () => {
        const job = await reserveJob();
        await db!.pool.query(`SELECT * FROM public.attach_creative_generation_media_receipt($1,$2,$3,$4)`, [job.id, owner, "p1", "running"]);
        await expect(
          db!.pool.query(`SELECT * FROM public.attach_creative_generation_media_receipt($1,$2,$3,$4)`, [job.id, owner, "p2", "running"]),
        ).rejects.toThrow(/cannot accept a receipt/);
      });

      it("marks a job submission-uncertain only from reserved, and is a no-op once past it", async () => {
        const job = await reserveJob();
        const marked = await db!.pool.query(`SELECT * FROM public.mark_creative_generation_media_uncertain($1,$2)`, [job.id, owner]);
        expect(marked.rows[0].state).toBe("submission_uncertain");

        await db!.pool.query(`SELECT * FROM public.attach_creative_generation_media_receipt($1,$2,$3,$4)`, [job.id, owner, "p1", "queued"]);
        const noop = await db!.pool.query(`SELECT * FROM public.mark_creative_generation_media_uncertain($1,$2)`, [job.id, owner]);
        expect(noop.rows[0].state).toBe("queued"); // unchanged — only 'reserved' transitions
      });

      it("finishes a job as succeeded, storing outputs and cost, and enforces the reserved-budget cap", async () => {
        const job = await reserveJob();
        await db!.pool.query(`SELECT * FROM public.attach_creative_generation_media_receipt($1,$2,$3,$4)`, [job.id, owner, "p1", "running"]);

        await expect(
          db!.pool.query(
            `SELECT * FROM public.finish_creative_generation_media($1,$2,'succeeded',$3::jsonb,$4,null)`,
            [job.id, owner, JSON.stringify([{ assetId: "a1", mimeType: "image/png", byteLength: 1024, model: "test" }]), 999_999],
          ),
        ).rejects.toThrow(/exceeds the reserved budget/);

        const { rows } = await db!.pool.query(
          `SELECT * FROM public.finish_creative_generation_media($1,$2,'succeeded',$3::jsonb,$4,null)`,
          [job.id, owner, JSON.stringify([{ assetId: "a1", mimeType: "image/png", byteLength: 1024, model: "test" }]), 420],
        );
        expect(rows[0].state).toBe("succeeded");
        expect(rows[0].data.costCents).toBe(420);
        expect(rows[0].data.outputs).toHaveLength(1);
      });

      it("finishes a job as failed, storing the error and requiring no outputs", async () => {
        const job = await reserveJob();
        await db!.pool.query(`SELECT * FROM public.attach_creative_generation_media_receipt($1,$2,$3,$4)`, [job.id, owner, "p1", "running"]);
        const { rows } = await db!.pool.query(
          `SELECT * FROM public.finish_creative_generation_media($1,$2,'failed',null,null,$3)`,
          [job.id, owner, "Provider returned an error"],
        );
        expect(rows[0].state).toBe("failed");
        expect(rows[0].data.error).toBe("Provider returned an error");
      });

      it("refuses to finish a job that is still reserved (no receipt attached yet)", async () => {
        const job = await reserveJob();
        await expect(
          db!.pool.query(`SELECT * FROM public.finish_creative_generation_media($1,$2,'failed',null,null,$3)`, [job.id, owner, "x"]),
        ).rejects.toThrow(/cannot be finished from this state/);
      });

      it("finish clears the lease, so a later claim never re-polls a completed job", async () => {
        const job = await reserveJob();
        await db!.pool.query(`SELECT * FROM public.attach_creative_generation_media_receipt($1,$2,$3,$4)`, [job.id, owner, "p1", "running"]);
        await db!.pool.query(`SELECT * FROM public.claim_creative_generation_media($1)`, [job.id]);
        await db!.pool.query(
          `SELECT * FROM public.finish_creative_generation_media($1,$2,'succeeded',$3::jsonb,$4,null)`,
          [job.id, owner, JSON.stringify([{ assetId: "a1", mimeType: "image/png", byteLength: 1024, model: "test" }]), 1],
        );
        const row = await db!.pool.query(`SELECT lease_token, lease_until FROM public.creative_generation_runs WHERE id = $1`, [job.id]);
        expect(row.rows[0].lease_token).toBeNull();
        expect(row.rows[0].lease_until).toBeNull();
      });
    });

    describe("claim_creative_generation_media — poll-loop worker claim", () => {
      async function queuedJob() {
        const req = sampleRequest({ businessId });
        const reserved = await db!.pool.query(
          `SELECT * FROM public.reserve_creative_generation_media($1,$2,$3,$4::jsonb)`,
          [owner, businessId, "openai-test", JSON.stringify(req)],
        );
        await db!.pool.query(`SELECT * FROM public.attach_creative_generation_media_receipt($1,$2,$3,$4)`, [reserved.rows[0].id, owner, "p1", "queued"]);
        return reserved.rows[0] as { id: string };
      }

      it("claims a queued job and sets a lease, without changing its state", async () => {
        const job = await queuedJob();
        const { rows } = await db!.pool.query(`SELECT * FROM public.claim_creative_generation_media($1)`, [job.id]);
        expect(rows[0].id).toBe(job.id);
        expect(rows[0].state).toBe("queued"); // claim never changes a media job's provider-reported state
        expect(rows[0].lease_token).not.toBeNull();
        expect(rows[0].lease_until).not.toBeNull();
      });

      it("does not claim a job that is still reserved (never submitted)", async () => {
        const req = sampleRequest({ businessId });
        const reserved = await db!.pool.query(
          `SELECT * FROM public.reserve_creative_generation_media($1,$2,$3,$4::jsonb)`,
          [owner, businessId, "openai-test", JSON.stringify(req)],
        );
        const { rows } = await db!.pool.query(`SELECT * FROM public.claim_creative_generation_media($1)`, [reserved.rows[0].id]);
        expect(rows[0].id).toBeNull(); // RETURNS <composite> (not SETOF): a NULL result is one all-null row, not zero rows
      });

      it("does not claim an already-leased job (two overlapping ticks never double-poll)", async () => {
        const job = await queuedJob();
        await db!.pool.query(`SELECT * FROM public.claim_creative_generation_media($1)`, [job.id]);
        const second = await db!.pool.query(`SELECT * FROM public.claim_creative_generation_media($1)`, [job.id]);
        expect(second.rows[0].id).toBeNull();
      });

      it("reclaims a stale lease so a crashed worker's job can be retried", async () => {
        const job = await queuedJob();
        await db!.pool.query(`SELECT * FROM public.claim_creative_generation_media($1)`, [job.id]);
        await db!.pool.query(`UPDATE public.creative_generation_runs SET lease_until = now() - interval '1 second' WHERE id = $1`, [job.id]);
        const { rows } = await db!.pool.query(`SELECT * FROM public.claim_creative_generation_media($1)`, [job.id]);
        expect(rows[0].id).toBe(job.id);
        expect(new Date(rows[0].lease_until as string).getTime()).toBeGreaterThan(Date.now());
      });

      it("cancels a job whose business authorization has been revoked since it was reserved", async () => {
        const job = await queuedJob();
        await db!.pool.query(`UPDATE public.business_members SET status = 'removed' WHERE business_id = $1 AND user_id = $2`, [businessId, owner]);
        const { rows } = await db!.pool.query(`SELECT * FROM public.claim_creative_generation_media($1)`, [job.id]);
        expect(rows[0].id).toBeNull();
        const after = await db!.pool.query(`SELECT state FROM public.creative_generation_runs WHERE id = $1`, [job.id]);
        expect(after.rows[0].state).toBe("cancelled");
      });

      it("release_creative_generation_media_lease frees a claimed job for the next tick without changing its state", async () => {
        const job = await queuedJob();
        await db!.pool.query(`SELECT * FROM public.claim_creative_generation_media($1)`, [job.id]);
        await db!.pool.query(`SELECT public.release_creative_generation_media_lease($1,$2)`, [job.id, owner]);
        const after = await db!.pool.query(`SELECT state, lease_token, lease_until FROM public.creative_generation_runs WHERE id = $1`, [job.id]);
        expect(after.rows[0].state).toBe("queued");
        expect(after.rows[0].lease_token).toBeNull();
        expect(after.rows[0].lease_until).toBeNull();

        const reclaimed = await db!.pool.query(`SELECT * FROM public.claim_creative_generation_media($1)`, [job.id]);
        expect(reclaimed.rows).toHaveLength(1);
      });
    });
  });
});
