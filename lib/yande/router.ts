import "server-only";
import { isCapabilityFunctional, type YandeCapability } from "@/lib/yande/capabilities";
import { anthropicProvider } from "@/lib/yande/providers/anthropic";
import type { YandeProvider } from "@/lib/yande/providers/types";

/**
 * Capability → provider routing (queue item #13). Anthropic is one registered provider among
 * others here, not a hardwired import of every caller — this registry is the one place a
 * second provider gets added. Today it holds exactly one entry, which is the honest state of
 * this codebase (see lib/yande/capabilities.ts's own status table), not a design limit: adding
 * a real second provider means implementing lib/yande/providers/types.ts's YandeProvider
 * interface and registering it below, nothing else changes.
 */
const REGISTERED_PROVIDERS: readonly YandeProvider[] = [anthropicProvider];

export type RoutedProvider = { provider: YandeProvider; capability: YandeCapability };

/**
 * Resolves which real provider serves a declared capability. Throws a clear, honest error for
 * any capability with no registered provider — this NEVER silently falls back to pretending a
 * missing capability (image/video/audio/3d generation, video analysis — see
 * capabilities.ts) is handled by whatever text model happens to be configured. A caller that
 * needs image generation and gets a chat reply instead would be exactly the "fake
 * functionality" this platform's own standing rules forbid.
 */
export function routeCapability(capability: YandeCapability): RoutedProvider {
  if (!isCapabilityFunctional(capability)) {
    throw new Error(
      `Yandé has no provider for "${capability}" yet — this capability is not implemented in this codebase (see lib/yande/capabilities.ts's status table for why).`,
    );
  }
  const provider = REGISTERED_PROVIDERS.find((p) => p.capabilities.includes(capability));
  if (!provider) {
    // A capability marked "functional" in capabilities.ts with no matching registered
    // provider is a real configuration bug (the two tables drifted), not a normal "missing"
    // case — fail loudly rather than silently, since this should never happen.
    throw new Error(`Yandé capability "${capability}" is marked functional but no provider claims it. This is a routing configuration bug.`);
  }
  return { provider, capability };
}

/** Every provider currently registered, for diagnostics/testing — not for picking one directly. */
export function registeredProviderIds(): string[] {
  return REGISTERED_PROVIDERS.map((p) => p.id);
}
