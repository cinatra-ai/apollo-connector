/**
 * Security proof: the credential WRITE actions `saveConnection` and
 * `clearConnection` (src/register.ts) are gated on the host action guard.
 *   1. requireAccess resolves "@cinatra-ai/host:extension-action-guard" and
 *      THROWS when the service is missing (fail-closed, never a silent skip);
 *   2. requireAccess delegates to `guard.require(PACKAGE_NAME, mode)` and
 *      requireManage calls it with "manage";
 *   3. the FIRST executable statement of each handler is
 *      `await requireManage();`;
 *   4. PACKAGE_NAME is this package's id.
 *
 * Where it runs: this repository's own CI skips its tests (it declares host
 * packages as optional peers), and the host's extension suites run them at the
 * commit the host pins.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/** This package's own `src/`, relative to this test file. */
const SRC = join(dirname(fileURLToPath(import.meta.url)), "..");

/** Brace-matched block body starting at the first `{` at/after `from`. */
function extractBraceBlock(source: string, from: number): string {
  let i = source.indexOf("{", from);
  const bodyStart = i;
  let depth = 0;
  for (; i < source.length; i++) {
    if (source[i] === "{") depth++;
    else if (source[i] === "}") {
      depth--;
      if (depth === 0) break;
    }
  }
  return source.slice(bodyStart + 1, i);
}

/** Body of the `const requireAccess = async (mode ...) => { ... }` arrow. */
function extractRequireAccessBody(source: string): string {
  const at = source.indexOf("const requireAccess = async");
  if (at === -1) throw new Error("requireAccess not found");
  return extractBraceBlock(source, source.indexOf("=>", at));
}

/** Body of the `handler: async ...` immediately following `id: "<actionId>"`. */
function extractActionHandlerBody(source: string, actionId: string): string {
  const idAt = source.indexOf(`id: "${actionId}"`);
  if (idAt === -1) throw new Error(`action ${actionId} not found`);
  const handlerAt = source.indexOf("handler: async", idAt);
  if (handlerAt === -1) throw new Error(`handler for ${actionId} not found`);
  return extractBraceBlock(source, source.indexOf("=>", handlerAt));
}

/**
 * Return the body with leading whitespace + line/block comments stripped, so the
 * remainder begins at the first EXECUTABLE statement. Asserting against THIS
 * (not merely the first `await`) closes the hole where a synchronous statement
 * is slipped in before the gate — which would still pass a first-`await` check.
 */
function firstExecutableStatement(body: string): string {
  let s = body;
  for (;;) {
    const before = s;
    s = s.replace(/^\s+/, "");
    if (s.startsWith("//")) {
      const nl = s.indexOf("\n");
      s = nl === -1 ? "" : s.slice(nl + 1);
    } else if (s.startsWith("/*")) {
      const end = s.indexOf("*/");
      s = end === -1 ? "" : s.slice(end + 2);
    }
    if (s === before) break;
  }
  return s;
}

const SOURCE = readFileSync(
  join(SRC, "register.ts"),
  "utf-8",
);

describe("apollo connection actions — register.ts manage gate", () => {
  it("requireAccess resolves the host action-guard and FAILS CLOSED when it is absent", () => {
    const body = extractRequireAccessBody(SOURCE);
    expect(body).toContain('"@cinatra-ai/host:extension-action-guard"');

    // Pin the fail-closed BRANCH structurally, not by substring: the
    // missing-guard check's block must open with a `throw` (a logged
    // early-return would pass a substring check while silently allowing the
    // ungated write to proceed).
    const checkAt = body.indexOf("if (!guard || typeof guard.require !== \"function\")");
    expect(checkAt, "missing-guard check present").toBeGreaterThanOrEqual(0);
    const branch = extractBraceBlock(body, checkAt);
    expect(
      firstExecutableStatement(branch).startsWith("throw new Error("),
      "missing-guard branch throws (fail-closed, never a logged skip)",
    ).toBe(true);

    // ...and the delegation to the guard happens AFTER the fail-closed check.
    const delegateAt = body.indexOf("await guard.require(PACKAGE_NAME, mode);");
    expect(delegateAt, "guard delegation present").toBeGreaterThan(checkAt);
  });

  it('requireManage is requireAccess at the "manage" tier', () => {
    expect(SOURCE).toContain('const requireManage = (): Promise<void> => requireAccess("manage");');
  });

  for (const actionId of ["saveConnection", "clearConnection"]) {
    it(`${actionId}: the FIRST executable statement is the requireManage gate`, () => {
      const body = extractActionHandlerBody(SOURCE, actionId);
      expect(firstExecutableStatement(body).startsWith("await requireManage();")).toBe(true);
    });
  }

  it("the gate targets the apollo-connector package id", () => {
    expect(SOURCE).toContain('const PACKAGE_NAME = "@cinatra-ai/apollo-connector";');
  });
});
