import type { MediaGenerationAdapter } from "./media-generation-contract";

/**
 * The real, currently-empty registry of configured media-generation
 * providers. No paid AI provider is configured anywhere in this codebase —
 * per this whole PR's hard constraint, no real provider credentials and no
 * paid generation calls. submitMediaJob() (media-generation-service.ts)
 * honestly reports "Media generation is not configured for this
 * capability" for every request rather than faking output, exactly as the
 * mandate asks: real job-lifecycle/adapter infrastructure, never a fake
 * result.
 *
 * Adding a real adapter here is a one-line change once the owner approves
 * specific provider credentials — nothing else in the lifecycle (routes,
 * store, poll loop) needs to change to pick it up.
 */
export const MEDIA_GENERATION_ADAPTERS: readonly MediaGenerationAdapter[] = [];
