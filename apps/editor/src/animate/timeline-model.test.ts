import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { ZERO_SPAN, hasErrors, parse, print, stripSpans, validate, type FileNode, type TimelineNode, type TimelineTrackNode, type Value } from "@griddle/lang";
import { applyOps, type Op } from "../model/ops";
import "./timeline-ops";
import { HUD_TEXT, TEST_REGISTRY, hudFile } from "../model/test-ops";
import {
  addTrack,
  clampDelta,
  deleteKeys,
  existingRefs,
  freshTimelineName,
  indexAtOrBefore,
  indexOfKey,
  keyId,
  keysInBox,
  moveKeys,
  neighborKey,
  newTimeline,
  parseKeyId,
  removeTrack,
  sameValue,
  setKey,
  setTimelineProps,
  trackIndex,
  trackLabel,
  valueAt,
  type KeyRef,
} from "./timeline-model";

const num = (v: number): Value => ({ t: "num", v });

function track(node: string, prop: string, keys: [number, number][]): TimelineTrackNode {
  return { kind: "track", node, prop, keys: keys.map(([frame, v]) => ({ kind: "key", frame, value: num(v), span: ZERO_SPAN })), span: ZERO_SPAN, comments: [] };
}

function timeline(frames: number, tracks: TimelineTrackNode[], over: Partial<TimelineNode> = {}): TimelineNode {
  return { kind: "timeline", name: "t", frames, fps: 8, loop: false, tracks, span: ZERO_SPAN, comments: [], trailingComments: [], ...over };
}

/** A random valid timeline: 1..30 frames, up to 4 tracks (distinct node.prop), each with sorted distinct in-range keys. */
const arbTimeline = fc
  .integer({ min: 1, max: 30 })
  .chain((frames) =>
    fc
      .array(
        fc.record({
          prop: fc.constantFrom("x", "y", "frame", "w", "h"),
          node: fc.constantFrom("ghost", "moon", "hp_fill"),
          frames: fc.uniqueArray(fc.integer({ min: 0, max: frames - 1 }), { maxLength: Math.min(frames, 8) }),
          values: fc.array(fc.integer({ min: -9, max: 9 }), { minLength: 8, maxLength: 8 }),
        }),
        { maxLength: 4 },
      )
      .map((specs) => {
        const seen = new Set<string>();
        const tracks: TimelineTrackNode[] = [];
        for (const s of specs) {
          const id = `${s.node}.${s.prop}`;
          if (seen.has(id)) continue;
          seen.add(id);
          tracks.push(track(s.node, s.prop, [...s.frames].sort((a, b) => a - b).map((f, i) => [f, s.values[i]!] as [number, number])));
        }
        return timeline(frames, tracks);
      }),
  );

/** The three facts every function must keep true. */
function wellFormed(tl: TimelineNode): void {
  expect(Number.isInteger(tl.frames) && tl.frames >= 1).toBe(true);
  const seen = new Set<string>();
  for (const t of tl.tracks) {
    const id = `${t.node}.${t.prop}`;
    expect(seen.has(id)).toBe(false);
    seen.add(id);
    let prev = -1;
    for (const k of t.keys) {
      expect(Number.isInteger(k.frame)).toBe(true);
      expect(k.frame).toBeGreaterThan(prev);
      expect(k.frame).toBeLessThan(tl.frames);
      prev = k.frame;
    }
  }
}

const allRefs = (tl: TimelineNode): KeyRef[] => tl.tracks.flatMap((t, i) => t.keys.map((k) => ({ track: i, frame: k.frame })));
const sample = (tl: TimelineNode): (Value | null)[][] => tl.tracks.map((t) => Array.from({ length: tl.frames }, (_, f) => valueAt(t, f)));

describe("key lookup", () => {
  it("indexOfKey and indexAtOrBefore agree with a linear scan", () => {
    fc.assert(
      fc.property(arbTimeline, fc.integer({ min: -2, max: 35 }), (tl, frame) => {
        for (const t of tl.tracks) {
          const linear = t.keys.findIndex((k) => k.frame === frame);
          expect(indexOfKey(t.keys, frame)).toBe(linear);
          let last = -1;
          t.keys.forEach((k, i) => {
            if (k.frame <= frame) last = i;
          });
          expect(indexAtOrBefore(t.keys, frame)).toBe(last);
        }
      }),
    );
  });

  it("a track holds its last key's value until the next key and has no value before the first", () => {
    const t = track("ghost", "frame", [[2, 5], [6, 7]]);
    expect([0, 1, 2, 3, 5, 6, 9].map((f) => valueAt(t, f))).toEqual([null, null, num(5), num(5), num(5), num(7), num(7)]);
  });

  it("key ids round trip", () => {
    fc.assert(
      fc.property(fc.nat(500), fc.nat(5000), (a, b) => {
        expect(parseKeyId(keyId(a, b))).toEqual({ track: a, frame: b });
      }),
    );
    expect(parseKeyId("x")).toBeNull();
    expect(parseKeyId("1:-2")).toBeNull();
  });
});

describe("setKey", () => {
  it("sets the value at the frame, keeps the invariants, and changes nothing else", () => {
    fc.assert(
      fc.property(arbTimeline, fc.constantFrom("ghost", "moon", "hp_fill"), fc.constantFrom("x", "y", "frame", "visible"), fc.nat(40), fc.integer({ min: -9, max: 9 }), (tl, node, prop, frame, v) => {
        const next = setKey(tl, node, prop, frame, num(v));
        wellFormed(next);
        if (frame >= tl.frames) return void expect(next).toBe(tl);
        const at = trackIndex(next, node, prop);
        expect(valueAt(next.tracks[at]!, frame)).toEqual(num(v));
        expect(indexOfKey(next.tracks[at]!.keys, frame)).toBeGreaterThanOrEqual(0);
        // Other tracks and other frames of the same track are untouched.
        tl.tracks.forEach((t, i) => {
          if (t.node === node && t.prop === prop) {
            expect(next.tracks[i]!.keys.filter((k) => k.frame !== frame)).toEqual(t.keys.filter((k) => k.frame !== frame));
          } else expect(next.tracks[i]).toBe(t);
        });
      }),
    );
  });

  it("returns the same timeline for the same key, and rejects a fractional or negative frame", () => {
    const tl = timeline(8, [track("ghost", "x", [[3, 1]])]);
    expect(setKey(tl, "ghost", "x", 3, num(1))).toBe(tl);
    expect(setKey(tl, "ghost", "x", -1, num(1))).toBe(tl);
    expect(setKey(tl, "ghost", "x", 1.5, num(1))).toBe(tl);
    expect(setKey(tl, "ghost", "x", 8, num(1))).toBe(tl);
    expect(setKey(tl, "ghost", "x", 3, num(2)).tracks[0]!.keys).toHaveLength(1);
  });

  it("creates the track when it is missing, at the end", () => {
    const tl = timeline(8, [track("ghost", "x", [])]);
    const next = setKey(tl, "moon", "y", 2, num(4));
    expect(next.tracks.map(trackLabel)).toEqual(["ghost > x", "moon > y"]);
  });
});

describe("tracks", () => {
  it("addTrack adds once, removeTrack removes by index", () => {
    const tl = timeline(8, []);
    const a = addTrack(tl, "ghost", "x");
    expect(a.tracks).toHaveLength(1);
    expect(addTrack(a, "ghost", "x")).toBe(a);
    expect(removeTrack(a, 0).tracks).toHaveLength(0);
    expect(removeTrack(a, 5)).toBe(a);
    expect(removeTrack(a, -1)).toBe(a);
  });
});

describe("deleteKeys", () => {
  it("removes exactly the referenced keys and keeps the tracks", () => {
    fc.assert(
      fc.property(arbTimeline, fc.array(fc.tuple(fc.nat(4), fc.nat(30)), { maxLength: 6 }), (tl, picks) => {
        const refs = picks.map(([track, frame]) => ({ track, frame }));
        const next = deleteKeys(tl, refs);
        wellFormed(next);
        expect(next.tracks).toHaveLength(tl.tracks.length);
        const gone = new Set(existingRefs(tl, refs).map((r) => keyId(r.track, r.frame)));
        expect(allRefs(next).map((r) => keyId(r.track, r.frame))).toEqual(allRefs(tl).map((r) => keyId(r.track, r.frame)).filter((id) => !gone.has(id)));
      }),
    );
  });
});

describe("moveKeys", () => {
  it("keeps the invariants, keeps the number of keys when nothing is replaced, and carries the values", () => {
    fc.assert(
      fc.property(arbTimeline, fc.integer({ min: -35, max: 35 }), fc.boolean(), fc.infiniteStream(fc.boolean()), (tl, delta, copy, flips) => {
        const picked = allRefs(tl).filter(() => flips.next().value);
        const { timeline: next, moved } = moveKeys(tl, picked, delta, copy);
        wellFormed(next);
        const d = clampDelta(tl, picked, delta);
        expect(Math.abs(d)).toBeLessThanOrEqual(Math.abs(delta));
        expect(moved).toHaveLength(picked.length);
        for (const r of picked) {
          const to = { track: r.track, frame: r.frame + d };
          expect(valueAt({ ...tl.tracks[r.track]!, keys: next.tracks[r.track]!.keys }, to.frame)).toEqual(valueAt({ ...tl.tracks[r.track]!, keys: tl.tracks[r.track]!.keys.filter((k) => k.frame === r.frame) }, r.frame));
          expect(moved.some((m) => m.track === to.track && m.frame === to.frame)).toBe(true);
        }
        // Tracks that nothing moved are the same objects.
        tl.tracks.forEach((t, i) => {
          if (!picked.some((p) => p.track === i) || d === 0) expect(next.tracks[i]).toBe(t);
        });
      }),
    );
  });

  it("a move by zero, or of nothing, changes nothing (sampling included)", () => {
    fc.assert(
      fc.property(arbTimeline, (tl) => {
        const all = allRefs(tl);
        expect(moveKeys(tl, all, 0).timeline).toBe(tl);
        expect(moveKeys(tl, [], 3).timeline).toBe(tl);
        expect(sample(moveKeys(tl, all, 0).timeline)).toEqual(sample(tl));
        // Moving every key of every track out of range is clamped to a no-op at the border.
        const clamped = moveKeys(tl, all, -1000).timeline;
        wellFormed(clamped);
      }),
    );
  });

  it("moving there and back restores the keys when nothing was replaced", () => {
    const tl = timeline(20, [track("ghost", "x", [[2, 1], [5, 2]]), track("moon", "y", [[3, 9]])]);
    const out = moveKeys(tl, allRefs(tl), 4);
    expect(out.timeline.tracks[0]!.keys.map((k) => k.frame)).toEqual([6, 9]);
    const back = moveKeys(out.timeline, out.moved, -4);
    expect(stripSpans(back.timeline)).toEqual(stripSpans(tl));
  });

  it("a moved key replaces the key it lands on; a copy leaves the original", () => {
    const tl = timeline(10, [track("ghost", "x", [[1, 1], [2, 2], [3, 3]])]);
    const moved = moveKeys(tl, [{ track: 0, frame: 1 }], 2).timeline;
    expect(moved.tracks[0]!.keys.map((k) => [k.frame, (k.value as { v: number }).v])).toEqual([[2, 2], [3, 1]]);
    const copied = moveKeys(tl, [{ track: 0, frame: 1 }], 2, true).timeline;
    expect(copied.tracks[0]!.keys.map((k) => [k.frame, (k.value as { v: number }).v])).toEqual([[1, 1], [2, 2], [3, 1]]);
  });

  it("clamps so no key leaves the timeline", () => {
    const tl = timeline(10, [track("ghost", "x", [[2, 1], [7, 2]])]);
    expect(clampDelta(tl, allRefs(tl), -50)).toBe(-2);
    expect(clampDelta(tl, allRefs(tl), 50)).toBe(2);
    expect(clampDelta(tl, allRefs(tl), 1.9)).toBe(1);
    expect(clampDelta(tl, [], 4)).toBe(0);
  });
});

describe("setTimelineProps", () => {
  it("shortening drops the keys that no longer fit and nothing else", () => {
    fc.assert(
      fc.property(arbTimeline, fc.integer({ min: 1, max: 35 }), fc.integer({ min: 1, max: 60 }), fc.boolean(), (tl, frames, fps, loop) => {
        const next = setTimelineProps(tl, { frames, fps, loop });
        wellFormed(next);
        expect(next.frames).toBe(frames);
        expect(next.fps).toBe(fps);
        expect(next.loop).toBe(loop);
        for (let t = 0; t < tl.tracks.length; t++) expect(next.tracks[t]!.keys).toEqual(tl.tracks[t]!.keys.filter((k) => k.frame < frames));
      }),
    );
  });

  it("ignores invalid values and no-ops", () => {
    const tl = timeline(8, []);
    expect(setTimelineProps(tl, { frames: 0, fps: 0 })).toBe(tl);
    expect(setTimelineProps(tl, { frames: 2.5, fps: 1.5 })).toBe(tl);
    expect(setTimelineProps(tl, { frames: 8, fps: 8, loop: false })).toBe(tl);
    expect(setTimelineProps(tl, {})).toBe(tl);
  });
});

describe("keysInBox", () => {
  it("is exactly the keys inside the box, whichever corner the drag started from", () => {
    fc.assert(
      fc.property(arbTimeline, fc.nat(5), fc.nat(5), fc.nat(35), fc.nat(35), (tl, t0, t1, f0, f1) => {
        const got = keysInBox(tl, t0, t1, f0, f1).map((r) => keyId(r.track, r.frame));
        const want = allRefs(tl)
          .filter((r) => r.track >= Math.min(t0, t1) && r.track <= Math.max(t0, t1) && r.frame >= Math.min(f0, f1) && r.frame <= Math.max(f0, f1))
          .map((r) => keyId(r.track, r.frame));
        expect(got).toEqual(want);
        expect(keysInBox(tl, t1, t0, f1, f0).map((r) => keyId(r.track, r.frame))).toEqual(want);
      }),
    );
  });
});

describe("neighborKey", () => {
  it("finds the next and previous key frame", () => {
    const t = track("ghost", "x", [[2, 1], [5, 2], [9, 3]]);
    expect([0, 2, 3, 5, 9].map((f) => neighborKey(t, f, 1))).toEqual([2, 5, 5, 9, null]);
    expect([0, 2, 3, 5, 9, 12].map((f) => neighborKey(t, f, -1))).toEqual([null, null, 2, 2, 5, 9]);
  });
});

describe("names", () => {
  it("freshTimelineName avoids the taken names and is snake_case", () => {
    expect(freshTimelineName(new Set())).toBe("anim");
    expect(freshTimelineName(new Set(["anim"]))).toBe("anim_2");
    expect(freshTimelineName(new Set(["anim", "anim_2", "anim_3"]))).toBe("anim_4");
    const t = newTimeline("anim");
    expect([t.frames, t.fps, t.loop, t.tracks.length]).toEqual([12, 8, true, 0]);
  });

  it("sameValue compares every kind of literal", () => {
    expect(sameValue(num(1), num(1))).toBe(true);
    expect(sameValue(num(1), { t: "bool", v: true })).toBe(false);
    expect(sameValue({ t: "vec", x: 1, y: 2 }, { t: "vec", x: 1, y: 2 })).toBe(true);
    expect(sameValue({ t: "list", items: [num(1)] }, { t: "list", items: [num(2)] })).toBe(false);
    expect(sameValue({ t: "str", v: "a" }, { t: "str", v: "a" })).toBe(true);
  });
});

// ------------------------------------------------------------------ through the operations and the file

const NAMES = ["idle_float", "hurt_flash", "low_blink"];

/** A random timeline operation against the example file's timelines. */
const arbOp: fc.Arbitrary<Op> = fc.oneof(
  fc.record({ t: fc.constant("setKey" as const), timeline: fc.constantFrom(...NAMES), node: fc.constantFrom("ghost", "moon"), prop: fc.constantFrom("x", "y", "frame"), frame: fc.integer({ min: 0, max: 7 }), value: fc.integer({ min: -5, max: 5 }).map(num) }),
  fc.record({ t: fc.constant("addTrack" as const), timeline: fc.constantFrom(...NAMES), node: fc.constantFrom("ghost", "moon"), prop: fc.constantFrom("x", "y", "visible") }),
  fc.record({ t: fc.constant("removeTrack" as const), timeline: fc.constantFrom(...NAMES), node: fc.constantFrom("ghost", "moon"), prop: fc.constantFrom("frame", "y") }),
  fc.record({ t: fc.constant("deleteKeys" as const), timeline: fc.constantFrom(...NAMES), refs: fc.array(fc.record({ track: fc.nat(2), frame: fc.nat(7) }), { maxLength: 4 }) }),
  fc.record({ t: fc.constant("moveKeys" as const), timeline: fc.constantFrom(...NAMES), refs: fc.array(fc.record({ track: fc.nat(2), frame: fc.nat(7) }), { maxLength: 4 }), delta: fc.integer({ min: -8, max: 8 }), copy: fc.boolean() }),
  fc.record({ t: fc.constant("setTimelineProps" as const), timeline: fc.constantFrom(...NAMES), frames: fc.integer({ min: 1, max: 20 }), fps: fc.integer({ min: 1, max: 30 }), loop: fc.boolean() }),
);

describe("timeline operations on the example file", () => {
  it("any sequence of operations followed by their inverses restores the file exactly", () => {
    fc.assert(
      fc.property(fc.array(arbOp, { maxLength: 12 }), (ops) => {
        const start = hudFile();
        let file: FileNode = start;
        const inverses: Op[][] = [];
        for (const op of ops) {
          const r = applyOps(file, [op], { registry: TEST_REGISTRY });
          if (r === null) continue;
          file = r.file;
          inverses.push(r.inverse);
        }
        for (const inv of inverses.reverse()) {
          const r = applyOps(file, inv, { registry: TEST_REGISTRY });
          expect(r).not.toBeNull();
          file = r!.file;
        }
        expect(file).toEqual(start);
      }),
    );
  });

  it("the edited file still prints, parses and has no timeline errors", () => {
    fc.assert(
      fc.property(fc.array(arbOp, { maxLength: 10 }), (ops) => {
        let file = hudFile();
        for (const op of ops) file = applyOps(file, [op], { registry: TEST_REGISTRY })?.file ?? file;
        const text = print(file, TEST_REGISTRY);
        const back = parse(text);
        expect(hasErrors(back.diagnostics)).toBe(false);
        expect(print(back.file, TEST_REGISTRY)).toBe(text);
        const bad = validate(back.file, TEST_REGISTRY).filter((d) => d.severity === "error" && d.code.startsWith("grd/timeline"));
        expect(bad).toEqual([]);
      }),
      { numRuns: 60 },
    );
  });

  it("unknown timelines and missing tracks are skipped without recording anything", () => {
    const file = hudFile();
    expect(applyOps(file, [{ t: "setKey", timeline: "nope", node: "ghost", prop: "x", frame: 0, value: num(1) }])).toBeNull();
    expect(applyOps(file, [{ t: "removeTrack", timeline: "idle_float", node: "ghost", prop: "x" }])).toBeNull();
    expect(applyOps(file, [{ t: "moveKeys", timeline: "idle_float", refs: [{ track: 0, frame: 0 }], delta: 0 }])).toBeNull();
  });

  it("replaceTimeline and replaceMachine put a declaration back and report their inverse", () => {
    const file = hudFile();
    const tl = file.decls.find((d): d is TimelineNode => d.kind === "timeline")!;
    const edited = setTimelineProps(tl, { fps: tl.fps + 1 });
    const a = applyOps(file, [{ t: "replaceTimeline", name: tl.name, value: edited }])!;
    expect(a.file.decls.find((d) => d.kind === "timeline" && d.name === tl.name)).toBe(edited);
    expect(applyOps(a.file, a.inverse)!.file).toEqual(file);
    expect(applyOps(file, [{ t: "replaceTimeline", name: tl.name, value: tl }])).toBeNull();
    const m = file.decls.find((d) => d.kind === "machine")!;
    if (m.kind !== "machine") throw new Error("no machine");
    const m2 = { ...m, initials: m.initials.slice() };
    const b = applyOps(file, [{ t: "replaceMachine", name: m.name, value: m2 }])!;
    expect(applyOps(b.file, b.inverse)!.file).toEqual(file);
    expect(applyOps(file, [{ t: "replaceMachine", name: "Nope", value: m2 }])).toBeNull();
  });

  it("the example text itself has no timeline errors (the baseline of the property above)", () => {
    const { file } = parse(HUD_TEXT);
    expect(validate(file, TEST_REGISTRY).filter((d) => d.severity === "error")).toEqual([]);
  });
});
