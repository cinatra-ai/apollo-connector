"use server";

import { getApolloDeps } from "../deps";
import { searchApolloPeople } from "../index";

// Server action behind `<PeopleSearchWidget>`. The widget submits a company
// (domain or name) and the target titles; the action checks that the caller
// is signed in, then runs this connector's own Apollo people search (the same
// `searchApolloPeople` the `apollo_people_search` tool runs) and returns the
// people it found.
//
// Deterministic: no chat, no LLM, no agent. The first step is the actor
// check, the second the per-install access policy at the read tier
// (`getApolloDeps().requireReadAccess()`, the host action-guard service).
// The actor check: `getApolloDeps().getActor()` is the host `authSession` port, bound
// by this connector's register(ctx) (a "use server" action cannot close over
// ctx, hence the deps slot). `getActor()` does not throw and resolves `null`
// when no caller is signed in; the action then returns an error and never
// calls Apollo, because the search uses the instance's stored Apollo key.
//
// Returns a small projection of a person so the client widget can draw the
// result without server-only types.
export type PeopleSearchPerson = {
  name: string;
  title: string;
  email: string;
  company: string;
  location: string;
};

export type PeopleSearchResult =
  | { status: "found"; people: PeopleSearchPerson[]; total: number }
  | { status: "not_found" }
  | { status: "error"; message: string };

/** A value without spaces that contains a dot is read as a domain or URL;
 *  anything else is read as a company name. */
function looksLikeDomain(company: string): boolean {
  return !/\s/.test(company) && company.includes(".");
}

function parseTitles(raw: string): string[] {
  return raw
    .split(",")
    .map((title) => title.trim())
    .filter((title) => title.length > 0);
}

export async function searchApolloPeopleAction(
  formData: FormData,
): Promise<PeopleSearchResult> {
  const actor = await getApolloDeps().getActor();
  if (!actor) {
    return { status: "error", message: "Not authenticated." };
  }
  // The per-install access policy: a signed-in caller the policy denies read
  // access to this connector never reaches Apollo.
  try {
    await getApolloDeps().requireReadAccess();
  } catch (err) {
    return {
      status: "error",
      message: err instanceof Error && err.message ? err.message : "Access denied.",
    };
  }

  const company = String(formData.get("company") ?? "").trim();
  if (!company) {
    return { status: "error", message: "Company is required." };
  }
  const titles = parseTitles(String(formData.get("titles") ?? ""));

  try {
    const result = await searchApolloPeople({
      ...(looksLikeDomain(company)
        ? { organizationDomains: [company] }
        : { organizationName: company }),
      ...(titles.length > 0 ? { personTitles: titles } : {}),
      agentLabel: null,
    });
    if (result.people.length === 0) return { status: "not_found" };
    return {
      status: "found",
      people: result.people.map((person) => ({
        name: person.name ?? "",
        title: person.title ?? "",
        email: person.email ?? "",
        company: person.company ?? "",
        location: person.location ?? "",
      })),
      total: result.pagination?.total_entries ?? result.people.length,
    };
  } catch (err) {
    return {
      status: "error",
      message: err instanceof Error ? err.message : "Search failed.",
    };
  }
}
