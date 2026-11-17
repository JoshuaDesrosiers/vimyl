import { describe, expect, it } from "vitest";
import type { EventTargetLike } from "@griddle/core";
import { splitTarget } from "./host";

class Log implements EventTargetLike {
  events: string[] = [];
  constructor(private readonly name: string) {}
  addEventListener(type: string): void {
    this.events.push(`${this.name}+${type}`);
  }
  removeEventListener(type: string): void {
    this.events.push(`${this.name}-${type}`);
  }
}

describe("splitTarget", () => {
  it("keyboard and pointer events go to the canvas, gamepad connection events to the window", () => {
    const canvas = new Log("canvas");
    const win = new Log("window");
    const target = splitTarget(canvas, win);
    const fn = (): void => undefined;
    for (const type of ["keydown", "keyup", "pointerdown", "pointermove", "blur", "gamepadconnected", "gamepaddisconnected"]) {
      target.addEventListener(type, fn);
      target.removeEventListener(type, fn);
    }
    expect(canvas.events).toEqual(["keydown", "keyup", "pointerdown", "pointermove", "blur"].flatMap((t) => [`canvas+${t}`, `canvas-${t}`]));
    expect(win.events).toEqual(["gamepadconnected", "gamepaddisconnected"].flatMap((t) => [`window+${t}`, `window-${t}`]));
  });

  it("without a window (a worker, Node) everything goes to the canvas", () => {
    const canvas = new Log("canvas");
    const target = splitTarget(canvas, {});
    target.addEventListener("gamepadconnected", () => undefined);
    expect(canvas.events).toEqual(["canvas+gamepadconnected"]);
  });
});
