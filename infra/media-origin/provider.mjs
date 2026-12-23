// Media-origin provider contract.
//
// This module exists so the rest of Kebu never calls serve()/ledger() in
// media.mjs/usage.mjs directly as if they *were* TAKK. They are not. They
// are a local, SQLite-backed video-origin HTTP server and usage meter that
// this repository built for itself, under the TEMPORARY_LOCAL_FALLBACK
// label below, because the independent TAKK platform (mbayangxo/TAKK) has
// no live hosted deployment yet to integrate against — see
// docs/TAKK-RECONCILIATION-NOTE.md for the audit that established this.
//
// A MediaOriginProvider must implement:
//   serve(config, stage, emit?) -> Promise<{server, close()}>
//     Start serving the configured video assets for `stage`
//     ('qa' | 'production'). `emit` receives log lines.
//   ledger(file, stage, source, period, limit) -> Meter
//     Open a usage meter scoped to (stage, source, period) with the given
//     request budget. Returns an object with .media(dbFile), .flush(url),
//     .close().
//
// Real TAKK integration (not yet built — TAKK's own hosting-readiness
// audit found HTTPS/TLS, domain routing, telemetry, backups, rollback and
// tenant isolation all RED/YELLOW, tested only against local doubles, so
// there is nothing live to call yet):
//   TAKK /v1/deploy/*   — push a build/asset bundle to a TAKK-hosted origin
//   TAKK /v1/cloud/*    — manage the running origin (start/stop/scale)
//   TAKK /v1/domains/*  — bind a public hostname to the origin
// When TAKK is capable, a `takkAdapter` implementing this same contract
// belongs in this file, calling those endpoints instead of SQLite + a
// local HTTP server. Nothing else in Kebu should need to change, because
// callers only ever go through createMediaOriginProvider() below.

import {serve} from './media.mjs'
import {ledger} from './usage.mjs'

export const TEMPORARY_LOCAL_FALLBACK = 'local-fallback'
export const TAKK = 'takk'

const localFallbackProvider = {
  kind: TEMPORARY_LOCAL_FALLBACK,
  serve,
  ledger,
}

// `which` lets a caller or test ask for a provider explicitly; defaults to
// the only one that currently exists. Asking for 'takk' fails loudly
// instead of silently falling back, so a future rollout can never be
// mistaken for already having happened.
export function createMediaOriginProvider(which = TEMPORARY_LOCAL_FALLBACK) {
  if (which === TEMPORARY_LOCAL_FALLBACK) return localFallbackProvider
  if (which === TAKK)
    throw Error('TAKK media-origin adapter not yet implemented: TAKK has no live hosted deployment to call. See docs/TAKK-RECONCILIATION-NOTE.md.')
  throw Error(`Unknown media-origin provider: ${which}`)
}
