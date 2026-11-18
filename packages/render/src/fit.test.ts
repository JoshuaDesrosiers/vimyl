import { describe, expect, it } from "vitest";
import { parse, print } from "@griddle/lang";
import { loadForRender } from "./test-scenes";

const SRC = `griddle 1
palette p {
  . transparent
  k #000000
  w #ffffff
}
sprite panel 6x6 palette=p {
  wwwwww
  wkkkkw
  wkkkkw
  wkkkkw
  wkkkkw
  wwwwww
}
nineslice panel { top 2 right 2 bottom 2 left 2 fill stretch }
viewmodel Menu {
  label: text = "OK"
}
artboard A 96x32 bg=k {
  nineslice button: panel at 4,4 size fit pad=3,2 {
    text label align center color=w bind Menu.label
  }
}
`;

describe("size fit: a button sized by its bound label", () => {
  it("parses and prints `size fit pad=X,Y`", () => {
    const { file, diagnostics } = parse(SRC);
    expect(diagnostics.filter((d) => d.severity === "error")).toEqual([]);
    expect(print(file)).toContain("nineslice button: panel at 4,4 size fit pad=3,2 {");
  });

  it("is as wide as the text plus padding and border, and follows the binding as the text changes", () => {
    const s = loadForRender(SRC);
    s.scene.advance(0);
    s.renderer.draw(s.scene);
    const button = s.scene.find("button")!;
    const font = s.assets.fontOf("");
    const widthFor = (t: string) => 2 + 2 * 3 + font.width(t) + 2;
    expect(button.width).toBe(widthFor("OK"));
    expect(button.height).toBe(2 + 2 * 2 + font.glyphH + 2);
    s.scene.viewModels.get("Menu")!.set("label", "CONTINUE");
    s.scene.advance(0);
    s.renderer.draw(s.scene);
    expect(button.width).toBe(widthFor("CONTINUE"));
    expect(button.width).toBeGreaterThan(widthFor("OK"));
  });
});
