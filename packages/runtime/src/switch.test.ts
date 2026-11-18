import { describe, expect, it } from "vitest";
import { formatDiagnostic } from "@griddle/lang";
import { tryMount, type Player } from "./player";
import { testPage, type TestPage } from "./test-support";

const SRC = `griddle 1
palette p {
  . transparent
  k #000000
  w #ffffff
}
viewmodel Nav {
  go: trigger
}
artboard Menu 32x16 bg=k label="Menu" {
  rect play_btn at 2,2 size 12x6 fill=w
}
artboard Settings 48x24 bg=w label="Settings" {
  rect back at 2,2 size 12x6 fill=k
}
machine Flow {
  initial menu
  state menu { }
  state settings { goto Settings }
  menu -> settings on Nav.go
}
`;

async function start(t: TestPage): Promise<Player> {
  const r = await tryMount(t.container.element, SRC, t.options({ artboard: "Menu" }));
  if (!r.ok) throw new Error(r.diagnostics.map(formatDiagnostic).join("\n"));
  return r.player;
}

describe("switching artboards", () => {
  it("switchArtboard shows another artboard in the same canvas, with a fresh scene and an artboard event", async () => {
    const t = testPage();
    const p = await start(t);
    expect(p.artboard).toBe("Menu");
    expect(p.artboards).toEqual(["Menu", "Settings"]);
    const canvas = t.canvases.length;
    const seen: string[] = [];
    p.on("artboard", (n) => seen.push(n));
    expect(await p.switchArtboard("Settings")).toBe(true);
    expect(p.artboard).toBe("Settings");
    expect(p.scene.find("back")).not.toBeNull();
    expect(p.scene.find("play_btn")).toBeNull();
    expect(t.canvases.length).toBe(canvas);
    expect(seen).toEqual(["Settings"]);
    p.destroy();
  });

  it("an unknown name is refused with a diagnostic and nothing changes", async () => {
    const p = await start(testPage());
    const codes: string[] = [];
    p.on("diagnostic", (d) => codes.push(d.code));
    expect(await p.switchArtboard("Nope")).toBe(false);
    expect(codes).toContain("runtime/unknown-artboard");
    expect(p.artboard).toBe("Menu");
    p.destroy();
  });

  it("a state with goto switches after the frame it is entered in", async () => {
    const t = testPage();
    const p = await start(t);
    p.fire("Nav.go");
    t.loop.run(2);
    await Promise.resolve();
    await Promise.resolve();
    for (let i = 0; i < 5 && p.artboard !== "Settings"; i++) await new Promise((r) => setTimeout(r, 0));
    expect(p.artboard).toBe("Settings");
    p.destroy();
  });

  it("a script can ask with scene.switchArtboard", async () => {
    const t = testPage();
    const p = await start(t);
    p.scene.switchArtboard("Settings");
    t.loop.run(1);
    for (let i = 0; i < 5 && p.artboard !== "Settings"; i++) await new Promise((r) => setTimeout(r, 0));
    expect(p.artboard).toBe("Settings");
    p.destroy();
  });
});
