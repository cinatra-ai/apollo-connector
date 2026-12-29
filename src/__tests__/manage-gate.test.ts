/**
 * Security proof, by behaviour: the credential WRITE actions `saveConnection`
 * and `clearConnection` run behind the host's manage guard.
 *
 * The test activates the connector with a fake host that records every call on
 * a host port (the network included), takes each handler from what
 * `register(ctx)` REGISTERED, and calls it. For each handler:
 *   - the guard denies: the handler rejects with the guard's error and the
 *     guard call is the only recorded call (so the guard also comes first and
 *     is awaited);
 *   - the guard service is absent: the handler rejects and nothing is called;
 *   - the guard allows: it was asked for "manage" on this package, once and
 *     first, and the write IS reached (so the two denials prove something).
 *
 * Where it runs: this repository's own CI skips its tests (it declares host
 * packages as optional peers), and the host's extension suites run them at the
 * commit the host pins.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { _resetApolloDepsForTests } from "../deps";
import { register } from "../register";

const PACKAGE_NAME = "@cinatra-ai/apollo-connector";
const GUARD_SERVICE = "@cinatra-ai/host:extension-action-guard";
const DENIED = "denied by the host guard";
const API_KEY = "apollo-test-key";

type Handler = (input: unknown) => Promise<unknown>;
type Guard = "allows" | "denies" | "absent";

/** Every call on a host port, in order. */
let calls: Array<{ port: string; args: unknown[] }> = [];
const calledPorts = () => calls.map((call) => call.port);

/** A host port whose every method records its call before it answers. */
function port(name: string, members: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(members).map(([key, member]) => [
      key,
      typeof member === "function"
        ? (...args: unknown[]) => {
            calls.push({ port: `${name}.${key}`, args });
            return member(...args);
          }
        : member,
    ]),
  );
}

/** Activate the connector on the fake host and return the registered handler. */
function registeredHandler(actionId: string, guard: Guard): Handler {
  const services: Record<string, unknown> = {
    "@cinatra-ai/host:connector-config": port("config", {
      read: (_key: string, fallback: unknown) => fallback,
      update: () => {},
    }),
    "nango-system": port("nango", {
      isNangoConfigured: () => true,
      getPrimarySavedNangoConnection: () => null,
      ensureNangoIntegration: async () => ({}),
      importNangoConnection: async () => ({}),
      getNangoCredentials: async () => ({ apiKey: API_KEY }),
      saveNangoConnectionRecord: async () => ({}),
      deleteNangoConnection: async () => ({}),
      clearNangoConnectionRecords: async () => ({}),
      providerConfigKeys: { apollo: "apollo-config" },
      connectionIds: { apollo: "apollo-connection" },
    }),
  };
  if (guard !== "absent") {
    services[GUARD_SERVICE] = port("guard", {
      // Settles on a later tick, so a handler that does not await it goes on.
      require: async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
        if (guard === "denies") throw new Error(DENIED);
      },
    });
  }

  const actions: Array<{ id: string; handler: Handler }> = [];
  register({
    capabilities: {
      registerProvider: () => {},
      resolveProviders: (capability: string) =>
        services[capability] ? [{ packageName: "host", impl: services[capability] }] : [],
    },
    telemetry: port("telemetry", { emitUsage: () => {} }),
    logger: port("logger", { warn: () => {}, capture: async () => {}, captureDirectory: () => "" }),
    ui: { registerAction: (action: { id: string; handler: Handler }) => actions.push(action) },
  } as unknown as Parameters<typeof register>[0]);

  const matches = actions.filter((action) => action.id === actionId);
  expect(matches, `"${actionId}" is registered exactly once`).toHaveLength(1);
  calls = [];
  return matches[0]!.handler;
}

beforeEach(() => {
  vi.stubGlobal("fetch", port("network", { fetch: async () => new Response("{}") }).fetch);
});

afterEach(() => {
  vi.unstubAllGlobals();
  _resetApolloDepsForTests();
});

const WRITE_ACTIONS = [
  {
    actionId: "saveConnection",
    input: { apiKey: API_KEY },
    writes: [
      "network.fetch",
      "nango.importNangoConnection",
      "nango.saveNangoConnectionRecord",
      "config.update",
    ],
  },
  {
    actionId: "clearConnection",
    input: {},
    writes: ["config.update", "nango.deleteNangoConnection", "nango.clearNangoConnectionRecords"],
  },
];

describe.each(WRITE_ACTIONS)("$actionId runs behind the host's manage guard", ({ actionId, input, writes }) => {
  it("rejects with the guard's error and touches nothing when the guard denies", async () => {
    const handler = registeredHandler(actionId, "denies");
    await expect(handler(input)).rejects.toThrow(DENIED);
    expect(calls).toEqual([{ port: "guard.require", args: [PACKAGE_NAME, "manage"] }]);
  });

  it("fails closed and touches nothing when the guard service is absent", async () => {
    const handler = registeredHandler(actionId, "absent");
    await expect(handler(input)).rejects.toThrow(/guard/);
    expect(calls).toEqual([]);
  });

  it("reaches the write once the guard allows manage on this package", async () => {
    const handler = registeredHandler(actionId, "allows");
    await handler(input);
    expect(calls[0]).toEqual({ port: "guard.require", args: [PACKAGE_NAME, "manage"] });
    expect(calledPorts().filter((name) => name === "guard.require")).toHaveLength(1);
    expect(calledPorts()).toEqual(expect.arrayContaining(writes));
  });
});
