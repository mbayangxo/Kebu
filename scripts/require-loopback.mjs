// Preloaded only into the disposable app server for manual acceptance.
import { appendFileSync } from "node:fs";
import { Socket } from "node:net";

const denialFile = process.env.KEBU_LOCAL_OUTBOUND_DENIAL_FILE;
if (!denialFile) throw new Error("Supply a disposable outbound-denial log.");

const connect = Socket.prototype.connect;
Socket.prototype.connect = function connectLoopbackOnly(...args) {
  // net.connect passes a normalized options array; Socket.connect also accepts raw arguments.
  const parameters = Array.isArray(args[0]) ? args[0] : args;
  const [first, second] = parameters;
  const options = first && typeof first === "object" ? first : null;
  const isUnixSocket = options?.path || (typeof first === "string" && Number.isNaN(Number(first)));
  const host = options?.host ?? (typeof second === "string" ? second : undefined);

  if (!isUnixSocket && host !== "127.0.0.1" && host !== "::1") {
    // Record an attempt even when application code catches the error and falls back.
    appendFileSync(denialFile, "Non-loopback socket denied\n");
    throw new Error("Disposable acceptance permits loopback connections only.");
  }
  return connect.apply(this, args);
};
