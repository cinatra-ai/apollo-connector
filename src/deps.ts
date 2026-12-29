// Host dependency injection for the apollo connector.
//
// Keeps the connector decoupled from sibling extensions and from host-internal
// services. The host binds concrete impls at boot via
// `registerApolloConnector(deps)`; runtime functions resolve them via
// `getApolloDeps()`. The host surfaces delivered here:
//   - `nango`     — Nango connection-storage (host-sourced from the
//                   nango-connector extension) so this connector carries NO
//                   non-SDK `@cinatra-ai/*` code dependency.
//   - `emitUsage` — usage-metric emission (host-sourced from metric-usage-api).
//   - `readConnectorConfigFromDatabase` / `updateConnectorConfigInDatabase` —
//                   the host connector-config KV accessor.
//   - `getActor`  — the signed-in caller (the granted `authSession` port), the
//                   check of the people search server action.
//
// Connector-config read/write moved INTO deps (cinatra#782): converting to the
// schema-config surface pulls this connector's `index.ts` into the
// `serverEntry` import graph via `register.ts`, and that graph forbids
// host-peer VALUE imports (`getExtensionConnectorConfig` /
// `setExtensionConnectorConfig` are SDK value imports the prod `file://` loader
// cannot resolve). `register.ts` already resolves the host connector-config
// service (`@cinatra-ai/host:connector-config`) LAZILY at call time and binds
// it here — the SAME KV row the SDK generic accessor addressed — so the surface
// stays SDK-type-only. Mirrors the anthropic/gemini/apify deps pattern.
//
// The deps slot is anchored on `globalThis` via a namespaced+versioned Symbol so
// the boot-time registration and the runtime callers — which live in
// SEPARATELY-COMPILED Next.js bundles (the /connectors page, the connector setup
// page, relocated "use server" actions) that do NOT import the registrar —
// resolve the SAME slot. A plain module-local binding would leave those bundles'
// instance unregistered → getApolloDeps() would throw. (Same reason as the SDK
// action-guard + apify/gemini deps + email-connector registry.)

/**
 * Structural shape of the Nango connection-storage surface apollo uses. Inlined
 * (NOT imported from `@cinatra-ai/nango-connector`) so the connector carries no
 * non-SDK `@cinatra-ai/*` code dependency — the host binds the concrete impls at
 * boot. Keys are literal-scoped to this connector's slug so an invalid key can't
 * compile here. Returns stay permissive (`unknown`); the connector reads
 * credentials defensively.
 */
export interface ApolloNangoCapability {
  /** True when the workspace has Nango configured (credentials present). */
  isConfigured(): boolean;
  /** The primary saved cinatra-side connection pointer for this connector, or
   *  null when none is saved. */
  getPrimarySavedConnection(
    connectorKey: "apollo",
  ): { providerConfigKey: string; connectionId: string; displayName?: string } | null;
  /** Ensure the provider-config (integration) row exists. */
  ensureIntegration(input: {
    provider: string;
    providerConfigKey: string;
    displayName: string;
  }): Promise<unknown>;
  /** Write the credential into Nango. Import WITHOUT `connectorKey` so the
   *  cinatra-side pointer is NOT auto-saved before verification — the caller
   *  saves it explicitly via `saveConnectionRecord` only after a verified readback. */
  importConnection(input: {
    providerConfigKey: string;
    connectionId: string;
    credentials: { type: string; apiKey: string };
  }): Promise<unknown>;
  /** Persist the cinatra-side pointer row AFTER a verified readback.
   *  `{ multiple: false }` enforces a single workspace-wide credential. */
  saveConnectionRecord(
    connectorKey: "apollo",
    record: { connectionId: string; providerConfigKey: string; metadata?: Record<string, unknown> },
    opts?: { multiple?: boolean },
  ): Promise<unknown>;
  /** Read back the stored credentials for a saved connection. */
  /** Read back the stored credentials. forceRefresh bypasses Nango's cache so
   *  write-then-read-back verification reads the just-written credential. */
  getCredentials(
    providerConfigKey: string,
    connectionId: string,
    opts?: { forceRefresh?: boolean },
  ): Promise<unknown>;
  /** Delete the Nango connection (scrubs stored credentials). */
  deleteConnection(providerConfigKey: string, connectionId: string): Promise<unknown>;
  /** Clear the cinatra-side pointer rows for this connector. */
  clearConnectionRecords(connectorKey: "apollo"): Promise<unknown>;
  /** Provider-config-key bag — only this connector's slug is read. */
  providerConfigKeys: { apollo: string };
  /** Connection-id bag — only this connector's slug is read. */
  connectionIds: { apollo: string };
}

/**
 * Structural mirror of the `apollo` usage event apollo emits (1:1 with
 * `@cinatra-ai/metric-usage-api`'s `ApolloUsageEvent`). Inlined so the connector
 * carries no non-SDK `@cinatra-ai/*` code dependency.
 */
export interface ApolloUsageEventInput {
  source: "apollo";
  operation: string;
  agentLabel: string | null;
  requestCount: number;
  resultCount: number;
  creditsConsumed: number;
  idempotencyKey: string;
  occurredAt: string;
}

/** The actor the host `authSession` port resolves (structural copy of the SDK
 *  `HostAuthSessionPort.getActor()` result, inlined so this module needs no SDK
 *  import). `null` = no signed-in caller. */
export type ApolloActorSummary = {
  userId: string | null;
  organizationId: string | null;
  orgRole: string | null;
} | null;

export interface ApolloConnectorDeps {
  /** Resolve the current actor (host-bound from `ctx.authSession.getActor()`).
   *  Does not throw: resolves `null` when no caller is signed in. The people
   *  search server action checks it before it calls Apollo. */
  getActor: () => Promise<ApolloActorSummary>;
  /** Enforce this installation's extension access policy at the read tier
   *  (host-bound from the action-guard service). Throws when the caller is
   *  denied or no guard is registered. The people search server action calls
   *  it before it calls Apollo. */
  requireReadAccess: () => Promise<void>;
  /** Nango connection-storage surface (host-bound from the nango-connector extension). */
  nango: ApolloNangoCapability;
  /** Emit a usage-metric event (host-bound from metric-usage-api). */
  emitUsage: (event: ApolloUsageEventInput) => void;
  /** Read this connector's config KV row (host-bound from
   *  `@cinatra-ai/host:connector-config`). Replaces the SDK generic
   *  `getExtensionConnectorConfig` value import (cinatra#782). */
  readConnectorConfigFromDatabase: <T>(configKey: string, fallback: T) => T;
  /** Change this connector's config KV row as it is stored now. `change` may run
   *  more than once, so it only computes the new settings. */
  updateConnectorConfigInDatabase: (
    configKey: string,
    change: (stored: Record<string, unknown>) => Record<string, unknown>,
  ) => void;
  /** Host-owned request/response log capture — `ctx.logger.capture` (cinatra#981).
   *  Storage/rotation is entirely host-side; this connector still owns the
   *  opt-in-everywhere gate (`isApolloBodyLoggingEnabled` — third-party PII,
   *  OFF unless explicitly enabled, in EVERY environment). */
  captureLog: (channel: string, entry: { label: string; kind: "request" | "response"; body: unknown }) => Promise<void>;
  /** The host-resolved on-disk directory `captureLog` entries land in — a
   *  read-only display value for the telemetry page (cinatra#981). */
  captureLogDirectory: (channel: string) => string;
}

const APOLLO_DEPS_KEY = Symbol.for("@cinatra-ai/apollo-connector:host-deps/v1");
type DepsHolder = { [k: symbol]: ApolloConnectorDeps | null | undefined };
const _holder = globalThis as unknown as DepsHolder;

/**
 * Wire the host's runtime deps. Called once at boot
 * (src/lib/register-transport-connectors.ts). Re-calling replaces — tests swap stubs.
 */
export function registerApolloConnector(deps: ApolloConnectorDeps): void {
  _holder[APOLLO_DEPS_KEY] = deps;
}

export function getApolloDeps(): ApolloConnectorDeps {
  const deps = _holder[APOLLO_DEPS_KEY];
  if (!deps) {
    throw new Error(
      "@cinatra-ai/apollo-connector: host runtime deps not registered. " +
        "Call registerApolloConnector(deps) at boot.",
    );
  }
  return deps;
}

/** @internal test-only. */
export function _resetApolloDepsForTests(): void {
  _holder[APOLLO_DEPS_KEY] = null;
}
