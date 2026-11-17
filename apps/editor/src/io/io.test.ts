import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { strToU8, zipSync } from "fflate";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { Project } from "../model/project";
import { HUD_TEXT } from "../model/test-ops";
import { Autosaver } from "./autosave";
import { extensionOf, isScriptPath, safePath, sameContent, type ProjectFiles } from "./files";
import { readDirectory, supportsDirectoryPicker, writeFiles } from "./fs-access";
import { IdbDraftStore, MemoryDraftStore, createDraftStore, draftFiles, makeDraft } from "./idb";
import { NEW_PROJECT_TEXT, Session } from "./session";
import { FakeTimers, MemoryDir, fakeEnv } from "./test-fs";
import { unzipProject, zipProject } from "./zip";

const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 255]);
const sample = (): ProjectFiles =>
  new Map<string, string | Uint8Array>([
    ["hud.grd", HUD_TEXT],
    ["scripts/Mover.ts", "export class Mover {}\n"],
    ["art/ghost.png", PNG],
  ]);

describe("paths", () => {
  it("safePath normalizes and refuses anything that leaves the folder", () => {
    expect(safePath("scripts\\Mover.ts")).toBe("scripts/Mover.ts");
    expect(safePath("./a//b/./c.grd")).toBe("a/b/c.grd");
    for (const bad of ["../evil", "a/../../evil", "/etc/passwd", "C:/x", "", ".", "a\0b"]) expect(safePath(bad)).toBeNull();
  });
  it("classifies by extension", () => {
    expect(extensionOf("a/b.GRD")).toBe("grd");
    expect(extensionOf(".gitignore")).toBe("");
    expect(isScriptPath("scripts/x/y.ts")).toBe(true);
    expect(isScriptPath("src/x.ts")).toBe(false);
  });
  it("property: a safe path never contains .. or a leading slash", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 40 }), (s) => {
        const p = safePath(s);
        if (p !== null) {
          expect(p.split("/")).not.toContain("..");
          expect(p.startsWith("/")).toBe(false);
          expect(p).not.toContain("\\");
        }
      }),
    );
  });
});

describe("zip", () => {
  it("round trips text and binary files, and is deterministic", () => {
    const z = zipProject(sample());
    expect(zipProject(sample())).toEqual(z);
    const r = unzipProject(z)!;
    expect(r.skipped).toEqual([]);
    expect(r.folder).toBeNull();
    expect([...r.files.keys()].sort()).toEqual(["art/ghost.png", "hud.grd", "scripts/Mover.ts"]);
    expect(r.files.get("hud.grd")).toBe(HUD_TEXT);
    expect(sameContent(r.files.get("art/ghost.png")!, PNG)).toBe(true);
  });

  it("property: any set of safe files round trips", () => {
    const name = fc.stringMatching(/^[a-z]{1,6}(\/[a-z]{1,6}){0,2}\.(grd|ts|png)$/);
    fc.assert(
      fc.property(fc.dictionary(name, fc.oneof(fc.string({ maxLength: 40 }), fc.uint8Array({ maxLength: 40 })), { maxKeys: 8 }), (dict) => {
        const files: ProjectFiles = new Map();
        for (const [k, v] of Object.entries(dict)) {
          // A file cannot also be a folder.
          if ([...files.keys()].some((o) => o.startsWith(`${k}/`) || k.startsWith(`${o}/`))) continue;
          const isText = extensionOf(k) !== "png";
          files.set(k, isText ? (typeof v === "string" ? v : new TextDecoder().decode(new Uint8Array(v.length))) : typeof v === "string" ? new TextEncoder().encode(v) : v);
        }
        const back = unzipProject(zipProject(files));
        if (files.size === 0) return;
        // A single top-level folder is stripped by design; compare the leaf names then.
        expect(back).not.toBeNull();
        expect(back!.files.size).toBe(files.size);
        if (back!.folder === null) for (const [k, v] of files) expect(sameContent(back!.files.get(k)!, v)).toBe(true);
      }),
      { numRuns: 100 },
    );
  });

  it("strips a single top-level folder (an archive made from a folder)", () => {
    const z = zipSync({ "myproj/hud.grd": strToU8("griddle 1\n"), "myproj/scripts/A.ts": strToU8("x") });
    const r = unzipProject(z)!;
    expect(r.folder).toBe("myproj");
    expect([...r.files.keys()].sort()).toEqual(["hud.grd", "scripts/A.ts"]);
  });

  it("skips path traversal, junk folders and over-limit entries, and reports them", () => {
    const z = zipSync({ "../evil.grd": strToU8("x"), "a/../../b.grd": strToU8("x"), "ok.grd": strToU8("griddle 1\n"), "__MACOSX/._ok.grd": strToU8("x"), "node_modules/x.js": strToU8("x"), "big.bin": new Uint8Array(5000) });
    const r = unzipProject(z, { files: 100, fileBytes: 1000, totalBytes: 10_000 })!;
    expect([...r.files.keys()]).toEqual(["ok.grd"]);
    expect(r.skipped.map((s) => s.reason).sort()).toEqual(["file too large", "unsafe path", "unsafe path"]);
    expect(unzipProject(zipSync({ a: new Uint8Array(600), b: new Uint8Array(600) }), { files: 100, fileBytes: 1000, totalBytes: 1000 })!.skipped).toHaveLength(1);
    expect(unzipProject(zipSync({ a: strToU8("1"), b: strToU8("2") }), { files: 1, fileBytes: 1000, totalBytes: 1000 })!.skipped).toEqual([{ path: "b", reason: "too many files" }]);
  });

  it("a corrupt archive is null, never an exception", () => {
    expect(unzipProject(new Uint8Array([1, 2, 3, 4]))).toBeNull();
    fc.assert(fc.property(fc.uint8Array({ maxLength: 200 }), (b) => void unzipProject(b)));
  });
});

describe("folder access", () => {
  it("reads every file of a folder recursively and skips junk folders", async () => {
    const dir = new MemoryDir("proj");
    dir.put("hud.grd", HUD_TEXT);
    dir.put("scripts/Mover.ts", "x");
    dir.put("art/ghost.png", PNG);
    dir.put("node_modules/dep/index.js", "no");
    dir.put(".git/config", "no");
    const files = await readDirectory(dir);
    expect([...files.keys()].sort()).toEqual(["art/ghost.png", "hud.grd", "scripts/Mover.ts"]);
    expect(typeof files.get("hud.grd")).toBe("string");
    expect(files.get("art/ghost.png")).toBeInstanceOf(Uint8Array);
  });

  it("writes files into subfolders and refuses a path that climbs out", async () => {
    const dir = new MemoryDir("proj");
    await writeFiles(dir, new Map([["a/b/c.grd", "x"], ["d.ts", "y"]]));
    expect(dir.text("a/b/c.grd")).toBe("x");
    expect(dir.text("d.ts")).toBe("y");
    await expect(writeFiles(dir, new Map([["../x", "no"]]))).rejects.toThrow(/leaves the project folder/);
  });

  it("feature-detects the picker", () => {
    expect(supportsDirectoryPicker({})).toBe(false);
    expect(supportsDirectoryPicker({ showDirectoryPicker: () => undefined })).toBe(true);
  });
});

describe("recovery drafts", () => {
  it("IndexedDB: put, get, list, delete, and bytes survive", async () => {
    const store = new IdbDraftStore(new IDBFactory());
    const files = sample();
    await store.put(makeDraft("hud", files, 5));
    await store.put(makeDraft("menu", new Map([["menu.grd", "griddle 1\n"]]), 9));
    const d = (await store.get("hud"))!;
    expect(d.savedAt).toBe(5);
    const back = draftFiles(d);
    expect(back.get("hud.grd")).toBe(HUD_TEXT);
    expect(sameContent(back.get("art/ghost.png")!, PNG)).toBe(true);
    expect((await store.list()).map((x) => x.key).sort()).toEqual(["hud", "menu"]);
    await store.delete("hud");
    expect(await store.get("hud")).toBeNull();
  });

  it("falls back to memory when IndexedDB is missing", async () => {
    const s = createDraftStore({});
    expect(s).toBeInstanceOf(MemoryDraftStore);
    await s.put(makeDraft("a", new Map(), 1));
    expect((await s.list()).length).toBe(1);
  });

  it("writes a draft every interval while dirty and changed, and deletes it when clean", async () => {
    let dirty = false;
    let rev = 0;
    const store = new MemoryDraftStore();
    const timers = new FakeTimers();
    const saver = new Autosaver({ name: () => "hud", dirty: () => dirty, revision: () => rev, snapshot: () => sample() }, store, timers, 2000, () => 42);
    saver.start();
    saver.start();
    expect(timers.active.size).toBe(1);
    expect([...timers.active.values()][0]!.ms).toBe(2000);
    expect(await saver.tick()).toBe(false);
    expect(saver.writes).toBe(0);
    dirty = true;
    rev = 1;
    expect(await saver.tick()).toBe(true);
    expect((await store.get("hud"))!.savedAt).toBe(42);
    expect(await saver.tick()).toBe(false);
    expect(saver.writes).toBe(1);
    rev = 2;
    expect(await saver.tick()).toBe(true);
    dirty = false;
    await saver.tick();
    expect(await store.get("hud")).toBeNull();
    saver.stop();
    expect(timers.active.size).toBe(0);
  });

  it("a draft from an earlier session is not deleted by a clean first tick, and a write error is reported and retried", async () => {
    const store = new MemoryDraftStore();
    await store.put(makeDraft("hud", sample(), 1));
    const timers = new FakeTimers();
    let dirty = false;
    const saver = new Autosaver({ name: () => "hud", dirty: () => dirty, revision: () => 1, snapshot: () => sample() }, store, timers);
    await saver.tick();
    expect(await store.get("hud")).not.toBeNull();
    const errors: unknown[] = [];
    saver.onError = (e) => errors.push(e);
    const failing = { ...store, put: async () => Promise.reject(new Error("disk full")), get: store.get.bind(store), delete: store.delete.bind(store), list: store.list.bind(store) };
    const s2 = new Autosaver({ name: () => "hud", dirty: () => true, revision: () => 1, snapshot: () => sample() }, failing, timers);
    s2.onError = (e) => errors.push(e);
    expect(await s2.tick()).toBe(false);
    expect(errors).toHaveLength(1);
    expect(await s2.tick()).toBe(false);
    expect(errors).toHaveLength(2);
    expect(dirty).toBe(false);
  });
});

describe("Session", () => {
  const open = async (env = fakeEnv()) => {
    const dir = new MemoryDir("hud");
    dir.put("hud.grd", HUD_TEXT);
    dir.put("scripts/Mover.ts", "export class Mover {}\n");
    env.nextDir = dir;
    const session = new Session(Project.fromFiles("scratch", new Map([["main.grd", NEW_PROJECT_TEXT]])), env);
    const r = await session.open();
    return { session, env, dir, r };
  };

  it("opens a folder and saves only what changed, as canonical text, leaving scripts untouched", async () => {
    const { session, dir, env, r } = await open();
    expect(r.ok).toBe(true);
    expect(session.project.value.name.value).toBe("hud");
    const project = session.project.value;
    project.activeDoc.value!.run("Move", [{ t: "setProp", node: { owner: "Hud", id: "ghost" }, key: "at", value: { t: "vec", x: 12, y: 42 } }]);
    expect(project.dirty.value).toBe(true);
    const res = await session.save();
    expect(res).toEqual({ ok: true, message: "Saved hud.grd" });
    expect(dir.writes).toEqual(["hud.grd"]);
    expect(dir.text("hud.grd")).toContain("sprite ghost at 12,42");
    expect(dir.text("scripts/Mover.ts")).toBe("export class Mover {}\n");
    expect(project.dirty.value).toBe(false);
    expect(env.messages.at(-1)).toBe("Saved hud.grd");
    expect(await session.save()).toEqual({ ok: true, message: "Nothing to save" });
    expect(dir.writes).toEqual(["hud.grd"]);
  });

  it("without the folder API it opens and saves zips", async () => {
    const env = fakeEnv(false);
    env.nextFile = { name: "hud.zip", bytes: zipProject(sample()) };
    const session = new Session(Project.fromFiles("scratch", new Map([["main.grd", NEW_PROJECT_TEXT]])), env);
    expect((await session.open()).ok).toBe(true);
    expect(session.project.value.name.value).toBe("hud");
    session.project.value.activeDoc.value!.run("Move", [{ t: "setProp", node: { owner: "Hud", id: "ghost" }, key: "at", value: { t: "vec", x: 1, y: 2 } }]);
    const r = await session.save();
    expect(r.ok).toBe(true);
    expect(env.downloads.map((d) => d.name)).toEqual(["hud.zip"]);
    const back = unzipProject(env.downloads[0]!.bytes)!;
    expect(back.files.get("hud.grd")).toContain("sprite ghost at 1,2");
    expect(session.project.value.dirty.value).toBe(false);
  });

  it("reports a bad zip, a folder without a .grd file and a cancelled picker as values", async () => {
    const env = fakeEnv(false);
    const session = new Session(Project.fromFiles("scratch", new Map([["main.grd", NEW_PROJECT_TEXT]])), env);
    env.nextFile = { name: "x.zip", bytes: new Uint8Array([1, 2, 3]) };
    expect(await session.open()).toEqual({ ok: false, message: "x.zip is not a valid zip file" });
    env.nextFile = null;
    expect((await session.open()).message).toBe("Open cancelled");
    env.nextFile = { name: "empty.zip", bytes: zipProject(new Map([["a.txt", "x"]])) };
    expect(await session.open()).toEqual({ ok: false, message: "empty has no .grd file" });
    expect(session.project.value.name.value).toBe("scratch");
  });

  it("a failing write is announced and leaves the project dirty", async () => {
    const { session, dir, env } = await open();
    session.project.value.activeDoc.value!.run("Move", [{ t: "setProp", node: { owner: "Hud", id: "ghost" }, key: "at", value: { t: "vec", x: 12, y: 42 } }]);
    dir.getFileHandle = async () => {
      throw new Error("permission denied");
    };
    const r = await session.save();
    expect(r).toEqual({ ok: false, message: "Could not save: permission denied" });
    expect(env.messages.at(-1)).toBe("Could not save: permission denied");
    expect(session.project.value.dirty.value).toBe(true);
  });

  it("save as writes every file into the picked folder", async () => {
    const { session, env } = await open();
    const target = new MemoryDir("copy");
    env.nextDir = target;
    expect((await session.saveAs()).ok).toBe(true);
    expect([...target.writes].sort()).toEqual(["hud.grd", "scripts/Mover.ts"]);
  });

  it("recovers an unsaved project from the draft written by the autosaver, then saves it", async () => {
    const env = fakeEnv();
    const { session } = await open(env);
    await session.start();
    session.project.value.activeDoc.value!.run("Move", [{ t: "setProp", node: { owner: "Hud", id: "ghost" }, key: "at", value: { t: "vec", x: 33, y: 42 } }]);
    env.timers.fire();
    await session.flushDraft();
    expect((await env.drafts.list()).map((d) => d.key)).toEqual(["hud"]);
    session.stop();

    const second = new Session(Project.fromFiles("hud", new Map([["main.grd", NEW_PROJECT_TEXT]])), env);
    await second.start();
    const draft = second.pendingDraft.value!;
    expect(draft.name).toBe("hud");
    expect(env.messages.at(-1)).toContain("recovered");
    expect((await second.restoreDraft(draft)).ok).toBe(true);
    expect(second.project.value.dirty.value).toBe(true);
    expect(second.project.value.activeDoc.value!.text()).toContain("sprite ghost at 33,42");
    const target = new MemoryDir("restored");
    env.nextDir = target;
    expect((await second.saveAs()).ok).toBe(true);
    expect(target.text("hud.grd")).toContain("sprite ghost at 33,42");
    expect(await env.drafts.get("hud")).toBeNull();
    second.stop();
  });

  it("dismissing a draft deletes it", async () => {
    const env = fakeEnv();
    await env.drafts.put(makeDraft("hud", sample(), 1));
    const session = new Session(Project.fromFiles("hud", new Map([["main.grd", NEW_PROJECT_TEXT]])), env);
    await session.start();
    expect(session.pendingDraft.value).not.toBeNull();
    await session.dismissDraft();
    expect(session.pendingDraft.value).toBeNull();
    expect(await env.drafts.list()).toEqual([]);
    session.stop();
  });

  it("a new project has one artboard and no errors", () => {
    const session = new Session(Project.fromFiles("x", new Map([["main.grd", NEW_PROJECT_TEXT]])), fakeEnv());
    expect(session.newProject("fresh").ok).toBe(true);
    const p = session.project.value;
    expect(p.name.value).toBe("fresh");
    expect(p.activeDoc.value!.problems.value.filter((d) => d.severity === "error")).toEqual([]);
    expect(p.activeOwner.value).toBe("Main");
  });
});
