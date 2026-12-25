import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const root = new URL("../../", import.meta.url);
const svg = readFileSync(new URL("cinatra/logo.svg", root), "utf8");

// The rules of core's cleaning step for a declared `cinatra.logo`
// (cinatra-ai/cinatra, sanitizeSvgToDataUri). Core keeps the file as it is or
// drops it whole, so a file that passes these rules keeps all its colours.
const TAGS = new Set(
  "svg g path rect circle ellipse line polyline polygon defs lineargradient radialgradient stop clippath mask symbol title desc metadata text tspan".split(" "),
);
const ATTRS = new Set(
  "id class viewbox width height x y x1 y1 x2 y2 cx cy r rx ry fx fy fr d points transform fill fill-opacity fill-rule stroke stroke-width stroke-linecap stroke-linejoin stroke-miterlimit stroke-dasharray stroke-dashoffset stroke-opacity opacity clip-path clip-rule mask offset stop-color stop-opacity gradientunits gradienttransform spreadmethod preserveaspectratio version color vector-effect shape-rendering color-interpolation color-interpolation-filters role aria-hidden aria-label focusable".split(" "),
);

describe("cinatra/logo.svg", () => {
  it("is the declared logo and passes core's cleaning step with all its colours", () => {
    const manifest = JSON.parse(readFileSync(new URL("package.json", root), "utf8"));
    expect(manifest.cinatra.logo).toBe("./cinatra/logo.svg");

    expect(Buffer.byteLength(svg, "utf8")).toBeLessThanOrEqual(16 * 1024);
    expect(svg.trim()).toMatch(/^<svg[\s>]/);
    expect(svg).not.toMatch(/&#|\\|<!doctype|<!entity|<!\[cdata/i);
    expect(svg).not.toMatch(/url\(\s*['"]?\s*(?!#)/i);
    for (const [, tag] of svg.matchAll(/<\s*\/?\s*([a-zA-Z_][\w.:-]*)/g)) {
      expect(TAGS.has(tag.toLowerCase()), tag).toBe(true);
    }
    for (const [, name] of svg.matchAll(/[\s"'/]([a-zA-Z_][\w.:-]*)\s*=/g)) {
      const attr = name.toLowerCase();
      if (attr !== "xmlns") expect(ATTRS.has(attr), attr).toBe(true);
    }

    expect(svg).toContain("<title>Apollo</title>");
    const colours = [
      ...new Set(
        [...svg.matchAll(/(?:fill|stroke|stop-color)="(#[0-9a-fA-F]+)"/g)].map((match) => match[1].toLowerCase()),
      ),
    ].sort();
    expect(colours).toEqual(["#1f1f1e"]);
  });
});
