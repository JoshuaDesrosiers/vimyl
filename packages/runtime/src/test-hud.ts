/** TEST-ONLY: the reference HUD (`examples/hud.grd`) and its script modules, as the player is given them. */
import { readFileSync } from "node:fs";
import type { ScriptModules } from "./source";

type Mod = Record<string, unknown>;
const SCRIPTS = ["PlayerController", "Spawner", "Pickup", "Damager", "DamageTrail"] as const;

/** The text of `examples/hud.grd`. */
export const hudSource = readFileSync(new URL("../../../examples/hud.grd", import.meta.url), "utf8");

/** The four script modules, keyed by the specifier the file writes. */
export const hudScripts: ScriptModules = Object.fromEntries(
  await Promise.all(SCRIPTS.map(async (n) => [`./scripts/${n}.ts`, (await (import(/* @vite-ignore */ `../../../examples/scripts/${n}.ts`) as Promise<Mod>))] as const)),
);
