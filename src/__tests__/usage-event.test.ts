// The usage event of a people search: the neutral event of a billed call, with its cost. The event goes through the
// register entry, as the host gets it.

import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ExtensionHostContext, HostUsageEvent } from "@cinatra-ai/sdk-extensions";
import { _resetApolloDepsForTests } from "../deps";
import { searchApolloPeople } from "../index";
import { register } from "../register";

const NOW = new Date("2027-01-02T03:04:05.678Z");
let sent: HostUsageEvent[];
let answer: () => Response;

beforeEach(() => {
  sent = [];
  answer = () => Response.json({ people: [{ id: "p-1", name: "A" }], pagination: { total_entries: 40 } });
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  vi.stubGlobal("fetch", async () => answer());
  const services: Record<string, unknown> = {
    "nango-system": {
      isNangoConfigured: () => true,
      getPrimarySavedNangoConnection: () => ({ providerConfigKey: "cinatra-apollo", connectionId: "c-1" }),
      getNangoCredentials: async () => ({ apiKey: "a-key" }),
      providerConfigKeys: { apollo: "cinatra-apollo" },
      connectionIds: { apollo: "c-1" },
    },
    "@cinatra-ai/host:connector-config": { read: () => ({ loggingEnabled: false }), update: () => {} },
  };
  register({
    telemetry: { emitUsage: (event: HostUsageEvent) => void sent.push(event) },
    logger: { warn: () => {} },
    ui: { registerAction: () => {} },
    capabilities: {
      registerProvider: () => {},
      resolveProviders: (name: string) => (services[name] ? [{ impl: services[name] }] : []),
    },
  } as unknown as ExtensionHostContext);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  _resetApolloDepsForTests();
});

it("a people search is one event with no credits and no cost", async () => {
  await searchApolloPeople({ organizationName: "Example", agentLabel: "Prospecting" });
  await searchApolloPeople({ organizationName: "Example" });
  const event = {
    source: "service", operation: "people_search", unit: "credit", quantity: 0, costUsd: 0,
    idempotencyKey: expect.stringMatching(/^[0-9a-f-]{36}$/), occurredAt: NOW.toISOString(),
  };
  expect(sent).toEqual([{ ...event, agentLabel: "Prospecting" }, { ...event, agentLabel: null }]);
  expect(new Set(sent.map((one) => one.idempotencyKey)).size).toBe(2);
});

// The host stores no event whose label breaks its rules, and the search would then be missing from the usage.
it.each([
  ["with spaces around it", "  Prospecting ", "Prospecting"],
  ["of two lines", "Prospecting\nfor\tsales", "Prospecting for sales"],
  ["that is blank", " \n ", null],
  ["that is empty", "", null],
  ["with half a character", "Agent \ud83d", "Agent"],
  ["of the longest length", "\u{1f600}".repeat(200), "\u{1f600}".repeat(200)],
  ["that is too long", "\u{1f600}".repeat(201), "\u{1f600}".repeat(200)],
  ["that ends with a space where it is cut", `${"a".repeat(199)} b`, "a".repeat(199)],
])("an agent label %s is sent in the form that the host stores", async (_what, agentLabel, expected) => {
  await searchApolloPeople({ organizationName: "Example", agentLabel });
  expect(sent.map((event) => (event as { agentLabel?: unknown }).agentLabel)).toEqual([expected]);
});

it("a search that Apollo refuses is no event", async () => {
  answer = () => Response.json({ message: "No." }, { status: 422 });
  await expect(searchApolloPeople({ organizationName: "Example" })).rejects.toThrow("No.");
  expect(sent).toEqual([]);
});
