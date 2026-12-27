import { z } from "zod";
import { componentDefinitionSchema, componentDraftSchema, componentInstanceSchema, componentValuesSchema } from "./components";

export const fileNames = ["index.html", "styles.css", "app.js"] as const;
export type CodeFile = (typeof fileNames)[number];
export const filesSchema = z.strictObject({
  "index.html": z.string().min(1).max(10000),
  "styles.css": z.string().max(8000),
  "app.js": z.string().max(8000),
}).refine(files => new TextEncoder().encode(JSON.stringify(files)).length <= 46000, "Source exceeds the workspace limit");
export type CodeFiles = z.infer<typeof filesSchema>;
const rev = z.number().int().positive().max(2147483646);
/**
 * `instances` (which component is placed where, with what property values)
 * is versioned alongside `files` in every snapshot, because the two must
 * stay consistent for a restore to make sense. `components` (the project's
 * own template library) is NOT versioned here — like `store_project_id`,
 * it is current-value-only project metadata, not file content.
 */
export const snapshotSchema = z.object({revision:rev, files:filesSchema, instances:z.array(componentInstanceSchema).max(60).default([])});
export const workspaceSchema = z.object({
  id:z.string().uuid(), title:z.string(), revision:rev, files:filesSchema,
  store_project_id:z.string().uuid().nullable().optional(),
  components:z.array(componentDefinitionSchema).max(20).default([]),
  instances:z.array(componentInstanceSchema).max(60).default([]),
  history:z.array(snapshotSchema).max(8), updated_at:z.string(),
});
export type CodeWorkspace = z.infer<typeof workspaceSchema>;
export const actionSchema = z.discriminatedUnion("action", [
  z.strictObject({action:z.literal("create"),title:z.string().trim().min(1).max(80)}),
  z.strictObject({action:z.literal("save"),id:z.string().uuid(),base:rev,files:filesSchema}),
  z.strictObject({action:z.literal("restore"),id:z.string().uuid(),base:rev,target:rev}),
  z.strictObject({action:z.literal("checkoutApproval"),id:z.string().uuid(),base:rev,mode:z.enum(["issue","revoke"])}),
  z.strictObject({action:z.literal("connectStore"),id:z.string().uuid(),base:rev,storeId:z.string().uuid().nullable()}),
  z.strictObject({action:z.literal("propose"),id:z.string().uuid(),base:rev,prompt:z.string().trim().min(1).max(1600),design:z.string().trim().max(1200).optional(),store:z.string().trim().max(63).regex(/^$|^[a-z0-9]+(?:-[a-z0-9]+)*$/),
    // Optional visual reference (a customer's own uploaded screenshot/photo)
    // for style guidance only — mirrors Build It For Me's styleReferenceUrls
    // field exactly, so the two creation surfaces behave the same way to a
    // customer. Never a content/layout source: see the systemPrompt in
    // app/api/code/route.ts for the exact instruction given to the model.
    imageUrls:z.array(z.string().trim().url().max(500)).max(4).optional()}),
  z.strictObject({action:z.literal("addComponent"),id:z.string().uuid(),base:rev,draft:componentDraftSchema}),
  z.strictObject({action:z.literal("addComponentFromMarketplace"),id:z.string().uuid(),base:rev,assetId:z.string().uuid()}),
  z.strictObject({action:z.literal("removeComponent"),id:z.string().uuid(),base:rev,componentId:z.string().trim().min(1).max(40)}),
  z.strictObject({action:z.literal("insertComponentInstance"),id:z.string().uuid(),base:rev,componentId:z.string().trim().min(1).max(40),values:componentValuesSchema}),
  z.strictObject({action:z.literal("updateComponentInstance"),id:z.string().uuid(),base:rev,instanceId:z.string().trim().min(1).max(40),values:componentValuesSchema}),
  z.strictObject({action:z.literal("removeComponentInstance"),id:z.string().uuid(),base:rev,instanceId:z.string().trim().min(1).max(40)}),
]);
export const proposalSchema = z.strictObject({
  summary:z.string().min(1).max(800),
  files:z.strictObject({"index.html":z.string().min(1).max(10000),"styles.css":z.string().max(8000),"app.js":z.string().max(8000)}),
});
export const starterFiles: CodeFiles = {
  "index.html": '<!doctype html>\n<html lang="en">\n<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>My Kebu app</title><link rel="stylesheet" href="styles.css"></head>\n<body><main><h1>My Kebu app</h1><p>Give your project a purpose, then make it yours.</p></main><script defer src="app.js"></script></body>\n</html>',
  "styles.css":"body { margin: 0; padding: 3rem 1.5rem; font: 16px system-ui; color: #182822; background: #faf8f3; }\nmain { max-width: 680px; margin: auto; }",
  "app.js":"// Add interaction for the exported app here.\n",
};
export function saveSnapshot(current:CodeWorkspace,files:CodeFiles,instances:CodeWorkspace["instances"]=current.instances){
  return {
    files,instances,revision:current.revision+1,
    history:[{revision:current.revision,files:current.files,instances:current.instances},...current.history].slice(0,8),
  };
}
