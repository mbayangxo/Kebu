// Run only with the accompanying disposable PostgreSQL / Auth / PostgREST launcher.
// Exercise the room engine and Builder's representation through ordinary user tokens.
// No admin credentials, fake sessions, or privileged database operations in this process.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { createServer } from "vite";

assert.equal(process.env.KEBU_ROOM_DISPOSABLE, "1");
const auth = "http://127.0.0.1:39001";
const api = "http://127.0.0.1:39002";
async function session(account, signup = false) {
  const response = await fetch(auth + (signup ? "/signup" : "/token?grant_type=password"), {
    method: "POST", redirect: "error", headers: { "Content-Type": "application/json" }, body: JSON.stringify(account),
  });
  assert.equal(response.status, 200, "Local Auth login or signup failed");
  const { access_token: token, user } = await response.json();
  assert.ok(token && user?.id);
  return {
    id: user.id,
    sessionId: JSON.parse(Buffer.from(token.split(".")[1], "base64url")).session_id,
    async logout() {
      const result = await fetch(auth + "/logout", { method: "POST", redirect: "error", headers: { Authorization: "Bearer " + token } });
      assert.ok(result.ok);
    },
    async request(path, method = "GET", data) {
      const response = await fetch(api + "/" + path, {
        method, redirect: "error",
        headers: { Authorization: "Bearer " + token, "Content-Type": "application/json", Prefer: "return=representation" },
        body: data && JSON.stringify(data),
      });
      if (!response.ok) throw Error(method + " " + path + " failed " + response.status + " " + (await response.json()).message);
      return response.json();
    },
  };
}

const vite = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true }, appType: "custom",
  resolve: { alias: { "@": resolve(".") } }, server: { middlewareMode: true, hmr: false, watch: null } });
try {
  const { screeningRoom, parseImmersiveSpace, objectPoseAtTime } = await vite.ssrLoadModule("/lib/create/immersive-space.ts");
  const { parseSectionProps } = await vite.ssrLoadModule("/lib/create/website-schema.ts");
  const { interactivityFieldsSchema, initialRuntime, dispatch } = await vite.ssrLoadModule("/lib/create/space-interactions.ts");
  const credentials = () => ({ email: randomUUID() + "@example.com", password: randomUUID() + "aA2!" });
  const account = credentials();
  const owner = await session(account, true);
  const [project] = await owner.request("projects", "POST", { owner_id: owner.id, title: "Room acceptance" });
  const [page] = await owner.request("project_pages", "POST", { project_id: project.id, title: "Screening", slug: "screening", sort_order: 0 });
  const room = screeningRoom();
  const [section] = await owner.request("project_sections", "POST", {
    page_id: page.id, section_type: "gallery", sort_order: 0, props: parseSectionProps("gallery", { layout: "space", space: room }),
  });
  const path = "project_sections?id=eq." + section.id;
  room.materials.trim.color = "#814125";
  room.lighting.exposure = 1.17;
  room.stops[0].camera.fov = 49;
  room.objects.find(o => o.id === "lamp").animation = [{ timeMs: 0, rotationY: 0 }, { timeMs: 1000, rotationY: 90 }];
  room.interactions = [
    { id: "door", trigger: { type: "click", target: "tv" }, actions: [{ type: "enter-portal", spaceId: "lobby", stopId: "welcome" }] },
    { id: "register", trigger: { type: "click", target: "sofa" }, actions: [{ type: "open-panel", panelId: "registration" }] },
  ];
  const props = parseSectionProps("gallery", { layout: "space", space: room });
  assert.equal((await owner.request(path, "PATCH", { props })).length, 1);
  await owner.logout();
  const other = await session(credentials(), true);
  assert.notEqual(other.id, owner.id);
  assert.deepEqual(await other.request(path), []);
  assert.deepEqual(await other.request(path, "PATCH", { props: { layout: "grid" } }), []);
  const reopened = await session(account);
  assert.equal(reopened.id, owner.id);
  assert.ok(reopened.sessionId && reopened.sessionId !== owner.sessionId);
  const [saved] = await reopened.request(path);
  assert.equal(saved.props.layout, "space");
  assert.deepEqual(saved.props.space, room);
  const parsed = parseImmersiveSpace(saved.props.space);
  assert.ok(parsed.ok, parsed.error);
  const actual = parsed.space;
  assert.equal(objectPoseAtTime(actual.objects.find(o => o.id === "lamp"), 500).rotationY, 45);
  const actions = interactivityFieldsSchema.parse(actual);
  const click = target => dispatch(actions, actual.stops, initialRuntime(actions, actual.stops), { type: "click", target }).effects;
  assert.deepEqual(click("tv"), [{ type: "portal", spaceId: "lobby", stopId: "welcome" }]);
  assert.deepEqual(click("sofa"), [{ type: "panel", panelId: "registration" }]);
  actual.lighting.exposure = 1.21;
  await reopened.request(path, "PATCH", { props: parseSectionProps("gallery", { layout: "space", space: actual }) });
  await reopened.logout();
  const third = await session(account);
  assert.deepEqual((await third.request(path))[0].props.space, actual);
  if (process.env.KEBU_ROOM_BROWSER === "1") {
    const { checkRoomBrowser } = await import("./room-browser-local.mjs");
    await checkRoomBrowser(project,account,section);
  }
  console.log("PASS room persistence, fresh logins, cross-account denial, motion, portal and panel dispatch, continued editing");
} finally {
  await vite.close();
}
