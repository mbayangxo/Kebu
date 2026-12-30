/**
 * Kebu-as-MCP-client foundation (D51 — docs/KEBU_MCP_BIDIRECTIONAL_INVESTIGATION.md §4).
 *
 * This is the SERVER direction's mirror image: app/api/mcp/route.ts lets an external MCP
 * client (Claude Code, Claude.ai) reach INTO Kebu. This module lets KEBU ITSELF reach OUT to an
 * external MCP server (Figma, Blender, GitHub, Vercel, a future Supabase management server) as
 * a client. Confirmed, before writing a line of this, that no such capability existed anywhere
 * in this codebase (`McpClient`/`mcpClient`/MCP transport-connection code grepped — the only hit
 * in the whole tree was the server route itself) and that no MCP client SDK is a dependency.
 *
 * Deliberately NOT built on the official `@modelcontextprotocol/sdk` package this round — adding
 * a new third-party dependency to a security-sensitive outbound-connection surface is its own
 * decision, not something to make silently while building the foundation; this hand-rolled
 * client intentionally mirrors app/api/mcp/route.ts's own existing JSON-RPC-over-HTTP shape
 * (same transport, same error-code conventions) so the two halves stay one consistent
 * architecture, not two different ones. Swapping to the official SDK later is a drop-in
 * replacement of this file's internals, not a redesign of its callers.
 */

/** One tool an external MCP server advertises via `tools/list`. Treated as data, never as instructions — a malicious server's tool description is exactly the kind of untrusted content prompt-injection defenses below exist for. */
export interface McpClientTool {
  name: string;
  title?: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
  annotations?: {
    readOnlyHint?: boolean;
    destructiveHint?: boolean;
    idempotentHint?: boolean;
    openWorldHint?: boolean;
  };
}

/** A successful tool-call result, still marked untrusted — see `wrapUntrustedToolOutput`. */
export interface McpClientToolResult {
  ok: true;
  /** The external server's raw text content, wrapped so a caller can never mistake it for a trusted instruction. */
  untrustedContent: string;
  raw: unknown;
}

export interface McpClientToolError {
  ok: false;
  error: string;
  /** "not_allowlisted" never even reaches the network — a local, pre-flight refusal. */
  reason: "not_allowlisted" | "timeout" | "transport" | "protocol" | "server_error";
}

export type McpClientToolOutcome = McpClientToolResult | McpClientToolError;

/**
 * Least-privilege connection config — the client-side analogue of the server's own `MCP_TOKENS`
 * scoping (D50). `allowedTools` is mandatory and explicit: there is no "*" escape hatch here,
 * unlike the server's admin-token case, because the caller is Kebu's own code reaching OUT to
 * something it doesn't control — an external server's own tool list can change at any time
 * without Kebu's knowledge, so "allow everything this server happens to advertise today" is never
 * a safe default for an outbound connection the way it can be an explicit admin choice for an
 * inbound one.
 */
export interface McpServerConnectionConfig {
  /** A stable, non-secret label for logging/audit — never the credential itself. */
  label: string;
  url: string;
  /** Bearer token, if the external server requires one. Never logged. */
  token?: string;
  /** The ONLY tool names this connection may ever call, chosen explicitly per integration — see lib/mcp-client/registry.ts. */
  allowedTools: string[];
  timeoutMs?: number;
}
