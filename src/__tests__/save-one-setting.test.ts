// A save of one Apollo setting keeps the settings beside it as they are stored
// at that moment, also when they change while the save waits for Apollo.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { _resetApolloDepsForTests } from "../deps";
import { clearApolloAPISettings, saveApolloAPISettings, saveApolloLoggingSettings } from "../index";
import { register } from "../register";

type Settings = Record<string, unknown>;

const KEY = "made-up-key";
let stored: Settings;
/** What this process read earlier; reads answer it, a change works on what is stored. */
let read: Settings;
let meanwhile: (() => void) | undefined;

const nango = {
  isNangoConfigured: () => true,
  providerConfigKeys: { apollo: "cinatra-apollo" },
  connectionIds: { apollo: "cinatra-apollo" },
  getPrimarySavedNangoConnection: () => null,
  ensureNangoIntegration: async () => null,
  importNangoConnection: async () => null,
  getNangoCredentials: async () => ({ apiKey: KEY }),
  saveNangoConnectionRecord: async () => undefined,
  deleteNangoConnection: async () => null,
  clearNangoConnectionRecords: async () => null,
};

type Surface = { saveLoggingSettings(enabled: boolean): Promise<void> };

/** Activates the connector on a host with this settings service; answers its logging surface. */
function activate(config: Settings): Surface {
  let surface: unknown;
  register({
    capabilities: {
      registerProvider: (capability: string, provider: { impl: unknown }) => {
        if (capability === "llm-provider-surface") surface = provider.impl;
      },
      resolveProviders: (capability: string) =>
        capability === "nango-system"
          ? [{ packageName: "host", impl: nango }]
          : capability === "@cinatra-ai/host:connector-config"
            ? [{ packageName: "host", impl: config }]
            : [],
    },
    telemetry: { emitUsage: () => {} },
    ui: { registerSetupSurface: () => {}, registerSettingsSurface: () => {}, registerAction: () => {} },
    logger: {
      debug: () => {},
      info: () => {},
      warn: () => {},
      error: () => {},
      capture: async () => {},
      captureDirectory: () => "/host-owned",
    },
  } as unknown as Parameters<typeof register>[0]);
  return surface as Surface;
}

const host = {
  read: () => read,
  write: (_key: string, value: Settings) => {
    stored = value;
  },
  update: (_key: string, change: (now: Settings) => Settings) => {
    // The host may run a change again when the row changed meanwhile.
    change({ ...read });
    stored = JSON.parse(JSON.stringify(change({ ...stored }))) as Settings;
  },
};

beforeEach(() => {
  _resetApolloDepsForTests();
  meanwhile = undefined;
  read = { loggingEnabled: false, peopleSearchAvailable: false };
  stored = { loggingEnabled: false, peopleSearchAvailable: true };
  vi.stubGlobal("fetch", async () => {
    meanwhile?.();
    return { ok: true, status: 200, text: async () => "{}" };
  });
});
afterEach(() => vi.unstubAllGlobals());

describe("saving one Apollo setting", () => {
  it("switching the log keeps the settings beside it", async () => {
    activate(host);
    await saveApolloLoggingSettings(true);
    expect(stored).toEqual({ loggingEnabled: true, peopleSearchAvailable: true });
  });

  it("switching the log from the host keeps the settings beside it", async () => {
    await activate(host).saveLoggingSettings(true);
    expect(stored).toEqual({ loggingEnabled: true, peopleSearchAvailable: true });
  });

  it("saving the key keeps the log switch that is stored during the save", async () => {
    activate(host);
    meanwhile = () => {
      stored = { ...stored, loggingEnabled: true };
    };
    const answer = await saveApolloAPISettings({ apiKey: KEY });
    expect(stored).toMatchObject({ loggingEnabled: true, peopleSearchAvailable: true });
    expect(answer.loggingEnabled).toBe(true);
  });

  it("removing the connection keeps the log switch as it is stored", async () => {
    activate(host);
    stored = { ...stored, loggingEnabled: true };
    await clearApolloAPISettings();
    expect(stored).toEqual({ loggingEnabled: true });
  });

  it("a host that cannot change one setting gets an error, and nothing is stored", async () => {
    const surface = activate({ read: host.read, write: host.write });
    const before = stored;
    await expect(saveApolloLoggingSettings(true)).rejects.toThrow("not saved");
    await expect(surface.saveLoggingSettings(true)).rejects.toThrow("not saved");
    expect(stored).toBe(before);
  });
});
