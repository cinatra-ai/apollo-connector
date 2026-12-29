// Apollo logging-settings CORE — a dependency-free LEAF module shared by:
//   - `./index.ts` (getApolloLoggingSettings / saveApolloLoggingSettings):
//     reads/writes through the SDK's generic connector-config accessor;
//   - `./register.ts` (the `llm-provider-surface` capability impl): reads/
//     writes through the host's `@cinatra-ai/host:connector-config` service —
//     the serverEntry graph must keep SDK peers type-only
//     (host-peer-value-import ban).
// Both back ends address the SAME host KV row (key "apollo"), so the two
// build sites can never drift on the settings shape.

import { APOLLO_LOG_CAPTURE_CHANNEL } from "./log-capture-channel";

/** The connector-config access both build sites inject (key-scoped KV). */
export type ApolloConfigAccess = {
  read<T>(key: string, fallback: T): T;
  /** Changes the settings as they are stored now. `change` may run more than once. */
  update(key: string, change: (stored: Record<string, unknown>) => Record<string, unknown>): void;
  /** The host-resolved on-disk directory `ctx.logger.capture` entries land in
   *  (cinatra#981) — a read-only display value; neither build site owns a raw
   *  filesystem path anymore. */
  captureDirectory(channel: string): string;
};

export const APOLLO_CONFIG_KEY = "apollo";

/**
 * Apollo people-search request/response bodies carry third-party PII (names,
 * emails, LinkedIn URLs). On-disk body logging is therefore OPT-IN: it is OFF
 * unless the operator has EXPLICITLY enabled it — in EVERY environment (no
 * dev-only default-on). An unset/absent preference is treated as OFF.
 */
export function isApolloBodyLoggingEnabled(explicitPreference: boolean | undefined): boolean {
  return explicitPreference === true;
}

export function makeApolloLoggingSettings(config: ApolloConfigAccess) {
  return {
    get: () => {
      const settings = config.read<{ loggingEnabled?: boolean }>(APOLLO_CONFIG_KEY, {});
      return {
        enabled: isApolloBodyLoggingEnabled(settings.loggingEnabled),
        directory: config.captureDirectory(APOLLO_LOG_CAPTURE_CHANNEL),
      };
    },
    save: async (enabled: boolean) => {
      config.update(APOLLO_CONFIG_KEY, (stored) => ({ ...stored, loggingEnabled: enabled }));
    },
  };
}
