/**
 * The `Accessible` component: what a node is to assistive technology.
 *
 * A node with an enabled `Accessible` whose `role` is not `none` is mirrored into the hidden DOM tree (see `mirror.ts`).
 * The component only holds the fields; enabling and disabling it registers it with the scene's {@link Members}, which is
 * how the mirror finds the nodes without walking the scene every frame.
 */
import { Component, fields, type Scene } from "@griddle/core";

/** Every role the component offers. `none` leaves the node out of the accessible tree. */
export const ROLES = ["none", "button", "progressbar", "slider", "checkbox", "text", "heading", "dialog", "img"] as const;
/** One of {@link ROLES}. */
export type Role = (typeof ROLES)[number];

/** How urgently changes of a text node are read out. */
export const ANNOUNCE_MODES = ["off", "polite", "assertive"] as const;
/** One of {@link ANNOUNCE_MODES}. */
export type AnnounceMode = (typeof ANNOUNCE_MODES)[number];

/** Roles a person can operate: they are focusable and receive pointer events. */
export function isInteractive(role: string): boolean {
  return role === "button" || role === "checkbox" || role === "slider";
}

/**
 * The `Accessible` components that are currently enabled in one scene, in the order they were enabled, plus a version
 * that moves whenever the set changes (so the mirror rebuilds only then).
 */
export class Members {
  readonly list: Accessible[] = [];
  /** Increases on every add and remove. */
  version = 0;

  /** Adds a component (once). */
  add(c: Accessible): void {
    if (this.list.indexOf(c) >= 0) return;
    this.list.push(c);
    this.version++;
  }

  /** Removes a component. */
  remove(c: Accessible): void {
    const i = this.list.indexOf(c);
    if (i < 0) return;
    this.list.splice(i, 1);
    this.version++;
  }
}

const members = new WeakMap<Scene, Members>();

/**
 * The enabled `Accessible` components of a scene.
 *
 * @example
 * const count = membersOf(scene).list.length;
 */
export function membersOf(scene: Scene): Members {
  let m = members.get(scene);
  if (m === undefined) {
    m = new Members();
    members.set(scene, m);
  }
  return m;
}

/**
 * Makes a node visible to screen readers, magnifiers and touch exploration. The role decides the real element that is
 * created for it (`button`, `progressbar`, ...). A `progress` node exposes its fill as `aria-valuenow`, mapped onto
 * `valueMin` to `valueMax`; a `text` node exposes its text, and with `announce` set it is read out when it changes.
 *
 * @example
 * // grd: Accessible { role: progressbar  label: "Health" }
 * node.get(Accessible)!.label = "Health";
 */
export class Accessible extends Component {
  static category = "Accessibility";
  static unique = true;
  static {
    fields(this, {
      role: { type: "enum", options: ROLES, tooltip: "What this node is to a screen reader. `none` leaves the node out of the accessible tree" },
      label: { tooltip: "Accessible name. Empty uses the node's own text, or its id" },
      description: { tooltip: "Longer help text read after the name" },
      announce: { type: "enum", options: ANNOUNCE_MODES, tooltip: "Announce changes of a text node in a live region (at most one announcement per 500 ms)" },
      tabIndex: { type: "int", min: 0, tooltip: "0 follows scene order; a positive number moves the control earlier in the Tab order" },
      hidden: { tooltip: "Keep this node out of the accessible tree" },
      valueMin: { tooltip: "progressbar and slider: the value at 0%" },
      valueMax: { tooltip: "progressbar and slider: the value at 100%" },
      checked: { tooltip: "checkbox: its state" },
    });
  }
  role: string = "none";
  label = "";
  description = "";
  announce: string = "off";
  tabIndex = 0;
  hidden = false;
  valueMin = 0;
  valueMax = 100;
  checked = false;

  onEnable(): void {
    membersOf(this.scene).add(this);
  }

  onDisable(): void {
    membersOf(this.scene).remove(this);
  }
}
