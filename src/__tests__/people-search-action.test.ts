// The people search widget's server action: it checks the signed-in caller
// through the host `authSession` port (the deps slot `getActor`), then runs
// this connector's own `searchApolloPeople` and returns the people it found.
// No chat, no LLM, no agent dispatch.

import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  searchApolloPeople: vi.fn(),
  getActor: vi.fn(),
  requireReadAccess: vi.fn(),
}));

vi.mock("../index", () => ({
  searchApolloPeople: mocks.searchApolloPeople,
  // register.ts imports these for its setup actions; unused here.
  getApolloAPIStatus: vi.fn(),
  saveApolloAPISettings: vi.fn(),
  clearApolloAPISettings: vi.fn(),
}));

import { searchApolloPeopleAction } from "../widgets/people-search-action";
import { _resetApolloDepsForTests, registerApolloConnector, type ApolloConnectorDeps } from "../deps";

const ACTOR = { userId: "user-1", organizationId: "org-1", orgRole: "member" };

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

beforeEach(() => {
  mocks.searchApolloPeople.mockReset();
  mocks.getActor.mockReset();
  mocks.requireReadAccess.mockReset();
  mocks.requireReadAccess.mockResolvedValue(undefined);
  registerApolloConnector({
    getActor: mocks.getActor,
    requireReadAccess: mocks.requireReadAccess,
  } as unknown as ApolloConnectorDeps);
});

afterEach(() => {
  _resetApolloDepsForTests();
});

describe("searchApolloPeopleAction", () => {
  it("refuses a caller who is not signed in and never searches Apollo", async () => {
    mocks.getActor.mockResolvedValue(null);
    const result = await searchApolloPeopleAction(form({ company: "example.com", titles: "CEO" }));
    expect(result).toEqual({ status: "error", message: "Not authenticated." });
    expect(mocks.searchApolloPeople).not.toHaveBeenCalled();
  });

  it("refuses a signed-in caller the per-install policy denies, with the guard's error, and never searches Apollo", async () => {
    mocks.getActor.mockResolvedValue(ACTOR);
    mocks.requireReadAccess.mockRejectedValue(new Error("Access to this extension is denied."));
    const result = await searchApolloPeopleAction(form({ company: "example.com", titles: "CEO" }));
    expect(result).toEqual({ status: "error", message: "Access to this extension is denied." });
    expect(mocks.requireReadAccess).toHaveBeenCalledTimes(1);
    expect(mocks.searchApolloPeople).not.toHaveBeenCalled();
  });

  it("runs the connector's own people search for an allowed caller and returns the people", async () => {
    mocks.getActor.mockResolvedValue(ACTOR);
    mocks.searchApolloPeople.mockResolvedValue({
      people: [
        { id: "p1", name: "Ada Example", title: "CEO", email: "ada@example.com", company: "Example", location: "Berlin" },
        { id: "p2", name: "Bo Example", title: undefined, email: undefined, company: "Example", location: "" },
      ],
      pagination: { page: 1, total_entries: 7 },
    });

    const result = await searchApolloPeopleAction(form({ company: "example.com", titles: " CEO, , CTO " }));

    expect(mocks.searchApolloPeople).toHaveBeenCalledWith({
      organizationDomains: ["example.com"],
      personTitles: ["CEO", "CTO"],
      agentLabel: null,
    });
    expect(result).toEqual({
      status: "found",
      people: [
        { name: "Ada Example", title: "CEO", email: "ada@example.com", company: "Example", location: "Berlin" },
        { name: "Bo Example", title: "", email: "", company: "Example", location: "" },
      ],
      total: 7,
    });
  });

  it("searches by company name when the value is not a domain", async () => {
    mocks.getActor.mockResolvedValue(ACTOR);
    mocks.searchApolloPeople.mockResolvedValue({ people: [], pagination: { page: 1, total_entries: 0 } });

    const result = await searchApolloPeopleAction(form({ company: "Example Corp", titles: "" }));

    expect(mocks.searchApolloPeople).toHaveBeenCalledWith({ organizationName: "Example Corp", agentLabel: null });
    expect(result).toEqual({ status: "not_found" });
  });

  it("returns an error for an empty company and for a failed search", async () => {
    mocks.getActor.mockResolvedValue(ACTOR);
    expect(await searchApolloPeopleAction(form({ company: "  " }))).toEqual({
      status: "error",
      message: "Company is required.",
    });
    expect(mocks.searchApolloPeople).not.toHaveBeenCalled();

    mocks.searchApolloPeople.mockRejectedValue(new Error("Apollo is not connected."));
    expect(await searchApolloPeopleAction(form({ company: "example.com" }))).toEqual({
      status: "error",
      message: "Apollo is not connected.",
    });
  });
});

describe("people search wiring", () => {
  it("requests the authSession host port", () => {
    const manifest = JSON.parse(readFileSync("package.json", "utf8"));
    expect(manifest.cinatra.requestedHostPorts).toContain("authSession");
  });

  it("register(ctx) binds the actor to authSession and the access check to the action guard at the read tier", async () => {
    const { register } = await import("../register");
    const { getApolloDeps } = await import("../deps");
    const guard = { require: vi.fn(async () => {}) };
    let guardRegistered = true;
    const ctx = {
      authSession: { getActor: vi.fn(async () => ACTOR) },
      capabilities: {
        registerProvider: () => {},
        resolveProviders: (capability: string) =>
          capability === "@cinatra-ai/host:extension-action-guard" && guardRegistered
            ? [{ packageName: "host", impl: guard }]
            : [],
      },
      telemetry: { emitUsage: () => {} },
      ui: { registerAction: () => {} },
      logger: { warn: () => {}, captureDirectory: () => "" },
    } as unknown as Parameters<typeof register>[0];

    register(ctx);

    expect(await getApolloDeps().getActor()).toEqual(ACTOR);
    await getApolloDeps().requireReadAccess();
    expect(guard.require).toHaveBeenCalledWith("@cinatra-ai/apollo-connector", "read");

    guardRegistered = false;
    await expect(getApolloDeps().requireReadAccess()).rejects.toThrow(/action-guard service is not registered/);
  });
});
