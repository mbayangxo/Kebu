import { expect, test } from "vitest";
import { open3jDatabase, owner, other, projectId } from "./fixtures/3j-database";
import { documentToRows } from "@/lib/create/kcd-adapter";
import { createKcdPublishedSnapshot, readKcdPublishedSnapshot } from "@/lib/create/kcd-published-snapshot";

test.skipIf(!process.env.KEBU_LOCAL_PGLITE_ROOT)("native restore checkpoints, rejects stale writes and leaves the live deployment alone", async () => {
  const db = await open3jDatabase();
  try {
    const original = await db.publish();
    await db.apply((await db.proposal()).transaction);
    const edited = await db.read();
    const checkpoint = createKcdPublishedSnapshot(edited).snapshot;
    const query = <T>(sql: string, args: unknown[] = []) => db.queryAs<T>("postgres", owner, sql, args);
    const version = (await query<{id:string}>("select id from website_versions where project_id=$1", [projectId])).rows[0];
    const source = async () => (await query<{draft:unknown}>("select kcd_publish_source($1,$2) draft", [projectId, owner])).rows[0].draft;
    const sql = "select restore_kcd_draft($1,$2,$3,$4,$5,$6,$7,$8)";
    const args = [projectId, owner, owner, version.id, original.snapshot, await source(), checkpoint,
      documentToRows(readKcdPublishedSnapshot(original.snapshot)!.nativeDocument)];
    await expect(db.queryAs("authenticated", other, sql, args)).rejects.toThrow(/permission denied/);
    await expect(query(sql, [projectId, other, ...args.slice(2)])).rejects.toThrow(/Unknown draft/);
    await query(sql, args);
    await expect(query(sql, args)).rejects.toThrow(/Draft changed/);
    expect((await db.read()).pages).toHaveLength(1);
    const before = (await query<{id:string,snapshot:unknown}>("select id,snapshot from website_versions where label='Before restore'")).rows[0];
    expect(before.snapshot).toEqual(checkpoint);
    await query(sql, [projectId,owner,owner,before.id,before.snapshot,await source(),original.snapshot,documentToRows(edited)]);
    const restored = await db.read();
    expect(restored.pages.map(p => p.id)).toEqual(edited.pages.map(p => p.id));
    expect(Object.values(restored.nodes).map(n => n.props)).toEqual(Object.values(edited.nodes).map(n => n.props));
    expect((await query<{snapshot:unknown}>("select snapshot from deployments where status='live'")).rows[0].snapshot).toEqual(original.snapshot);
  } finally {
    await db.close();
  }
}, 60000);
