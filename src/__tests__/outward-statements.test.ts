import { describe, it, expect } from "vitest";

import { registerApolloPrimitives } from "../mcp/registry";

// cinatra#4515: a registration states whether its tool acts outward on a
// person's behalf. `outward: {}` states that it does, `outward: "none"` that it
// does not (it only reads, or changes only this instance's own records), and no
// field states nothing. This test pins what every tool of this connector
// registers, so a new tool, or a changed statement, shows up here.
describe("what each Apollo tool states about acting outward (cinatra#4515)", () => {
  function registeredConfigs(): Map<string, Record<string, unknown>> {
    const configs = new Map<string, Record<string, unknown>>();
    const server = {
      registerTool: (name: string, config: Record<string, unknown>) => {
        configs.set(name, config);
      },
    } as unknown as Parameters<typeof registerApolloPrimitives>[0];
    registerApolloPrimitives(server);
    return configs;
  }

  const UNSTATED = "(nothing stated)";
  function statement(config: Record<string, unknown>): unknown {
    return "outward" in config ? config.outward : UNSTATED;
  }

  it("states exactly: none on apollo_people_search, nothing on the rest", () => {
    const stated = Object.fromEntries(
      [...registeredConfigs()].map(([name, config]) => [name, statement(config)]),
    );
    expect(stated).toEqual({
      apollo_status: UNSTATED,
      apollo_administration_get: UNSTATED,
      apollo_administration_logging: UNSTATED,
      apollo_validate: UNSTATED,
      apollo_people_search: "none",
    });
  });

  it("states the exact text \"none\" on apollo_people_search, not another value", () => {
    expect(registeredConfigs().get("apollo_people_search")?.outward).toBe("none");
  });

  it("states outward: {} on no tool", () => {
    const declared = [...registeredConfigs()]
      .filter(([, config]) => typeof config.outward === "object" && config.outward !== null)
      .map(([name]) => name);
    expect(declared).toEqual([]);
  });
});
