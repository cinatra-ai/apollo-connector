import { z } from "zod";
import type { ExtensionMcpToolServer } from "@cinatra-ai/sdk-extensions";
import { createApolloPrimitiveHandlers, validateKeySchema, peopleSearchSchema } from "./handlers";

const TOOL_META: Record<string, { description: string; inputSchema: z.ZodTypeAny }> = {
  "apollo_status": {
    description: "Get the current Apollo API connector connection status.",
    inputSchema: z.object({}),
  },
  "apollo_administration_get": {
    description: "Get Apollo API administration including connection state and feature availability.",
    inputSchema: z.object({}),
  },
  "apollo_administration_logging": {
    description: "Get Apollo API logging settings.",
    inputSchema: z.object({}),
  },
  "apollo_validate": {
    description: "Validate an Apollo API key. Uses the stored key if none is provided.",
    inputSchema: validateKeySchema,
  },
  "apollo_people_search": {
    description: "Contact enrichment and email lookup via Apollo. Search for people at a company by domain or name and get back verified emails, names, titles, and LinkedIn URLs — without saving to the workspace. Use this as the enrichment step in any workflow that needs to find or verify professional email addresses for a list of contacts. organizationDomains accepts full URLs (e.g. [\"https://example.com\"]) OR bare domains (e.g. [\"example.com\"]) — the tool normalizes them automatically, so you can pass the same targetWebsite URL used for scraping. organizationName is optional when organizationDomains is provided. Optionally add personTitles (e.g. [\"CEO\", \"CTO\"]) to narrow results.",
    inputSchema: peopleSearchSchema,
  },
};

// cinatra#4515: a registration states whether its tool acts outward on a
// person's behalf. Every tool of this connector states `outward: "none"`:
// - `apollo_people_search` searches Apollo's people index and returns the
//   matches without saving anything to the Apollo workspace; this instance keeps
//   only its own request log and usage record;
// - `apollo_status`, `apollo_administration_get` and
//   `apollo_administration_logging` read this instance's own settings and its
//   saved connection record;
// - `apollo_validate` sends one read request to Apollo's key check and changes
//   nothing at Apollo; this instance writes at most its own log file.
// The statement lets the host tell "does not act outward" from "nothing
// stated". It is a statement, not a permission: the host still decides the tool
// by its own rules. A host older than SDK ABI 2.9.0 cannot read the value and
// holds the tool during an agent run. Spread from a constant so an SDK config
// type without the field still accepts it.
const NO_OUTWARD_TOOL_NAMES = new Set([
  "apollo_status",
  "apollo_administration_get",
  "apollo_administration_logging",
  "apollo_validate",
  "apollo_people_search",
]);
const NO_OUTWARD = { outward: "none" as const };

export function registerApolloPrimitives(server: ExtensionMcpToolServer) {
  const handlers = createApolloPrimitiveHandlers();

  for (const [name, handler] of Object.entries(handlers)) {
    const meta = TOOL_META[name] ?? { description: name, inputSchema: z.object({}).passthrough() };
    server.registerTool(
      name,
      {
        title: name,
        description: meta.description,
        inputSchema: meta.inputSchema,
        ...(NO_OUTWARD_TOOL_NAMES.has(name) ? NO_OUTWARD : {}),
      },
      async (input) => {
        const result = await handler({
          primitiveName: name,
          input,
          actor: { actorType: "model", source: "agent" },
          mode: "agentic",
        });
        return {
          content: [{ type: "text", text: JSON.stringify(result) }],
          structuredContent: Array.isArray(result) ? { items: result } : typeof result === "object" && result !== null ? (result as Record<string, unknown>) : { result },
        };
      },
    );
  }
}
