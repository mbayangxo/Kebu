import { expect, it } from "vitest";
import { assertQaDatabase, localCluster } from "./kcd-db";

it("accepts only the disposable launcher URL and keeps the hosted guard separate", () => {
  const local = "postgresql://postgres@127.0.0.1:45678/postgres";
  expect(localCluster(local)).toBe(local);
  expect(localCluster(undefined)).toBeUndefined();
  expect(() => assertQaDatabase(local)).toThrow();
  for (const address of [
    local.replace("127.0.0.1", "example.org"), local + "?host=example.org",
    local.replace("45678", "1023"), local.replace("/postgres", "/live"),
    local.replace("postgres@", "postgres:password@"),
  ]) expect(() => localCluster(address)).toThrow();
});
