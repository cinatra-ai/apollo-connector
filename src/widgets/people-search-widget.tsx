"use client";

import { useImperativeHandle, useState } from "react";
import { WidgetShell, type WidgetProps } from "@cinatra-ai/sdk-ui";
import {
  Input,
  Label,
  PaginatedTable,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@cinatra-ai/design-primitives";

import {
  searchApolloPeopleAction,
  type PeopleSearchPerson,
} from "./people-search-action";

// Apollo people search widget. Submitting runs this connector's own people
// search through the `searchApolloPeopleAction` server action (actor check,
// then the same search the `apollo_people_search` tool runs) and draws the
// people it returns. No chat round-trip, no LLM, no agent.

export function PeopleSearchWidget({ resourceId, onSave, submitRef }: WidgetProps) {
  // resourceId = company domain or name to search.
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<PeopleSearchPerson[] | null>(null);
  const [titles, setTitles] = useState("CEO, CTO, VP Marketing");

  async function search(): Promise<boolean> {
    setLoading(true);
    setError(null);
    try {
      const formData = new FormData();
      formData.set("company", resourceId ?? "");
      formData.set("titles", titles);
      const result = await searchApolloPeopleAction(formData);
      if (result.status === "error") {
        setResults(null);
        setError(result.message);
        return false;
      }
      const people = result.status === "found" ? result.people : [];
      setResults(people);
      if (onSave) onSave({ company: resourceId, people });
      return true;
    } catch (e) {
      setResults(null);
      setError(e instanceof Error ? e.message : "Search failed.");
      return false;
    } finally {
      setLoading(false);
    }
  }

  useImperativeHandle(submitRef, () => ({ submit: () => search() }));

  return (
    <WidgetShell label="Apollo search" loading={false} error={error}>
      <div className="grid gap-4 rounded-panel border border-line bg-surface-strong p-4">
        <p className="text-sm font-semibold text-foreground">Search Apollo People</p>
        <p className="text-sm text-muted-foreground">Company: <strong>{resourceId}</strong></p>
        <Label className="grid gap-2 text-sm font-medium leading-normal">
          <span>Target titles</span>
          <Input
            type="text"
            value={titles}
            onChange={(e) => setTitles(e.target.value)}
            placeholder="CEO, CTO, VP Marketing"
            className="rounded-control border border-line bg-surface-strong px-4 py-3 text-sm outline-none transition focus:border-border"
          />
        </Label>
        {loading && <p className="text-xs text-muted-foreground">Searching...</p>}
        {results && results.length === 0 && (
          <p className="text-sm text-muted-foreground">No people found.</p>
        )}
        {results && results.length > 0 && (
            <PaginatedTable className="min-w-full text-sm">
              <TableHeader>
                <TableRow className="bg-surface-muted">
                  <TableHead className="px-3 py-2 text-left text-xs font-semibold text-muted-foreground">Name</TableHead>
                  <TableHead className="px-3 py-2 text-left text-xs font-semibold text-muted-foreground">Title</TableHead>
                  <TableHead className="px-3 py-2 text-left text-xs font-semibold text-muted-foreground">Email</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {results.map((person, i) => (
                  <TableRow key={i} className="border-t border-line">
                    <TableCell className="px-3 py-2 text-foreground">{person.name}</TableCell>
                    <TableCell className="px-3 py-2 text-muted-foreground">{person.title || "—"}</TableCell>
                    <TableCell className="px-3 py-2 text-muted-foreground">{person.email || "—"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </PaginatedTable>
        )}
      </div>
    </WidgetShell>
  );
}
