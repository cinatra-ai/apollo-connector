// @vitest-environment jsdom
//
// The people search widget, rendered: submitting runs the server action with
// the company and the titles, then the widget shows the people it got back
// (or "No people found", or the error) and passes them to onSave. The SDK
// shell and the design primitives are replaced by plain elements; the server
// action is replaced by a mock.

import { act, createRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";

const mocks = vi.hoisted(() => ({ searchApolloPeopleAction: vi.fn() }));

vi.mock("../widgets/people-search-action", () => ({
  searchApolloPeopleAction: mocks.searchApolloPeopleAction,
}));

vi.mock("@cinatra-ai/sdk-ui", () => ({
  WidgetShell: ({ error, children }: { error: string | null; children: ReactNode }) => (
    <div>
      {error ? <p role="alert">{error}</p> : null}
      {children}
    </div>
  ),
}));

vi.mock("@cinatra-ai/design-primitives", () => {
  const element =
    (tag: string) =>
    ({ children, ...props }: { children?: ReactNode } & Record<string, unknown>) => {
      const Tag = tag as "div";
      return <Tag {...(props as object)}>{children}</Tag>;
    };
  return {
    Input: element("input"),
    Label: element("label"),
    PaginatedTable: element("table"),
    TableHeader: element("thead"),
    TableBody: element("tbody"),
    TableRow: element("tr"),
    TableHead: element("th"),
    TableCell: element("td"),
  };
});

import { PeopleSearchWidget } from "../widgets/people-search-widget";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type SubmitHandle = { submit: () => Promise<boolean> };

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  mocks.searchApolloPeopleAction.mockReset();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

async function renderAndSubmit(onSave: (data: Record<string, unknown>) => void): Promise<boolean> {
  const submitRef = createRef<SubmitHandle | null>();
  act(() => {
    root.render(<PeopleSearchWidget resourceId="example.com" onSave={onSave} submitRef={submitRef} />);
  });
  let submitted = false;
  await act(async () => {
    submitted = await submitRef.current!.submit();
  });
  return submitted;
}

describe("PeopleSearchWidget", () => {
  it("submits the company and titles, shows the people found and passes them to onSave", async () => {
    const people = [
      { name: "Ada Example", title: "CEO", email: "ada@example.com", company: "Example", location: "Berlin" },
      { name: "Bo Example", title: "", email: "", company: "Example", location: "" },
    ];
    mocks.searchApolloPeopleAction.mockResolvedValue({ status: "found", people, total: 2 });
    const onSave = vi.fn();

    expect(await renderAndSubmit(onSave)).toBe(true);

    const sent = mocks.searchApolloPeopleAction.mock.calls[0][0] as FormData;
    expect(sent.get("company")).toBe("example.com");
    expect(sent.get("titles")).toBe("CEO, CTO, VP Marketing");

    const rows = Array.from(container.querySelectorAll("tbody tr")).map((row) =>
      Array.from(row.querySelectorAll("td")).map((cell) => cell.textContent),
    );
    expect(rows).toEqual([
      ["Ada Example", "CEO", "ada@example.com"],
      ["Bo Example", "—", "—"],
    ]);
    expect(onSave).toHaveBeenCalledWith({ company: "example.com", people });
  });

  it("shows No people found for an empty result", async () => {
    mocks.searchApolloPeopleAction.mockResolvedValue({ status: "not_found" });
    const onSave = vi.fn();

    expect(await renderAndSubmit(onSave)).toBe(true);

    expect(container.textContent).toContain("No people found.");
    expect(container.querySelector("table")).toBeNull();
    expect(onSave).toHaveBeenCalledWith({ company: "example.com", people: [] });
  });

  it("shows the action's error, draws no table and does not call onSave", async () => {
    mocks.searchApolloPeopleAction.mockResolvedValue({
      status: "error",
      message: "Access to this extension is denied.",
    });
    const onSave = vi.fn();

    expect(await renderAndSubmit(onSave)).toBe(false);

    expect(container.querySelector('[role="alert"]')?.textContent).toBe("Access to this extension is denied.");
    expect(container.querySelector("table")).toBeNull();
    expect(onSave).not.toHaveBeenCalled();
  });
});
