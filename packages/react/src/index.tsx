/**
 * @griddle/react: `<Griddle />`, the player as a React component.
 *
 * It holds no logic of its own: it mounts `@griddle/runtime`'s player once into a container, passes view model values to it,
 * and hands its events back to your callbacks. Changing `data`, `onState`, `onEvent` or `onError` never remounts; changing
 * `src`, `artboard`, `backend`, `fit` or `scale` does (those are what the player is built from).
 *
 * On the server it renders an empty container with the size you gave it, and the player starts on the client after hydration.
 *
 * @example
 * <Griddle
 *   src="/hud.grdb"
 *   artboard="Hud"
 *   data={{ Player: { hp, score } }}
 *   onState={({ machine, state }) => console.log(machine, state)}
 *   style={{ width: 480, height: 320 }}
 * />
 */
import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useRef, type CSSProperties, type ForwardedRef, type ReactElement } from "react";
import { tryMount, type Diagnostic, type LoadInput, type MountOptions, type Player, type PlayerEvents } from "@griddle/runtime";

/** View model values by view model name: `{ Player: { hp: 50 } }`. */
export type GriddleData = Readonly<Record<string, Readonly<Record<string, unknown>>>>;

/** Props of {@link Griddle}. */
export interface GriddleProps {
  /** A `.grd` or bundle URL, `.grd` text, a precompiled bundle (object or bytes). Changing it mounts a new player. */
  src: LoadInput;
  /** The artboard to run. Default: the first. */
  artboard?: string;
  /** View model values. Fields that changed since the last render are written to the player; nothing remounts. */
  data?: GriddleData;
  /** A state machine entered a state. */
  onState?: PlayerEvents["state"];
  /** A script emitted an event with `scene.emit`. */
  onEvent?: PlayerEvents["event"];
  /** The player could not start. */
  onError?: (diagnostics: readonly Diagnostic[]) => void;
  /** The player is running. */
  onReady?: (player: Player) => void;
  /** `"auto"` (default), `"webgl2"` or `"canvas2d"`. */
  backend?: NonNullable<MountOptions["backend"]>;
  /** `"integer"` (default), `"contain"` or `"fixed"`. */
  fit?: NonNullable<MountOptions["fit"]>;
  /** The scale of `fit="fixed"`. */
  scale?: number;
  /** Start playing right away. Default `true`; changing it later plays or pauses. */
  autoplay?: boolean;
  /** `false` leaves the accessibility layer out. */
  a11y?: MountOptions["a11y"];
  /** Script modules for `.grd` source, by the specifier written in `script "..."`. */
  scripts?: MountOptions["scripts"];
  /** Imports a script module `scripts` does not have. */
  importScript?: MountOptions["importScript"];
  /** Sizes the container. Anything else about its look is `className` and `style`. */
  width?: number | string;
  height?: number | string;
  className?: string;
  style?: CSSProperties;
}

/** What a `ref` on `<Griddle />` gives you. */
export interface GriddleHandle {
  /** The running player, or `null` while it loads and after an error. */
  readonly player: Player | null;
}

/** `useLayoutEffect` where there is a DOM, and `useEffect` (which does not run) on the server, without React's warning. */
const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

/** The fields of `next` that differ from `prev`, per view model. `null` when nothing changed. */
export function diffData(prev: GriddleData | undefined, next: GriddleData | undefined): Record<string, Record<string, unknown>> | null {
  if (next === undefined) return null;
  let changed: Record<string, Record<string, unknown>> | null = null;
  for (const name of Object.keys(next)) {
    const props = next[name]!;
    const before = prev?.[name];
    for (const key of Object.keys(props)) {
      const value = props[key];
      if (before !== undefined && Object.prototype.hasOwnProperty.call(before, key) && Object.is(before[key], value)) continue;
      changed ??= Object.create(null) as Record<string, Record<string, unknown>>;
      (changed[name] ??= Object.create(null) as Record<string, unknown>)[key] = value;
    }
  }
  return changed;
}

/** What identifies a source for remounting: a string or URL by value, a bundle or bytes by identity. */
function sourceKey(src: LoadInput): string | object {
  return src instanceof URL ? src.href : src;
}

function GriddleImpl(props: GriddleProps, ref: ForwardedRef<GriddleHandle>): ReactElement {
  const { src, artboard, backend, fit, scale, width, height, className, style } = props;
  const container = useRef<HTMLDivElement>(null);
  const player = useRef<Player | null>(null);
  // The latest props, read by the callbacks the player holds: changing a callback never remounts.
  const latest = useRef(props);
  latest.current = props;
  // The data the player was last given, to diff the next render against.
  const given = useRef<GriddleData | undefined>(undefined);

  useImperativeHandle(ref, () => ({ get player() { return player.current; } }), []);

  const key = sourceKey(src);
  useEffect(() => {
    const el = container.current;
    if (el === null) return;
    const abort = new AbortController();
    let mounted: Player | null = null;
    const p = latest.current;
    const options: MountOptions = { signal: abort.signal };
    if (p.artboard !== undefined) options.artboard = p.artboard;
    if (p.backend !== undefined) options.backend = p.backend;
    if (p.fit !== undefined) options.fit = p.fit;
    if (p.scale !== undefined) options.scale = p.scale;
    if (p.autoplay !== undefined) options.autoplay = p.autoplay;
    if (p.a11y !== undefined) options.a11y = p.a11y;
    if (p.scripts !== undefined) options.scripts = p.scripts;
    if (p.importScript !== undefined) options.importScript = p.importScript;
    if (p.data !== undefined) options.data = p.data;

    void tryMount(el, src, options).then((r) => {
      if (!r.ok) {
        if (!abort.signal.aborted) latest.current.onError?.(r.diagnostics);
        return;
      }
      if (abort.signal.aborted) {
        r.player.destroy();
        return;
      }
      mounted = r.player;
      player.current = r.player;
      given.current = p.data;
      r.player.on("state", (e) => latest.current.onState?.(e));
      r.player.on("event", (name, payload) => latest.current.onEvent?.(name, payload));
      // Whatever `data` became while the player was loading.
      const missed = diffData(given.current, latest.current.data);
      if (missed !== null) r.player.setData(missed);
      given.current = latest.current.data;
      latest.current.onReady?.(r.player);
    });

    return () => {
      abort.abort();
      mounted?.destroy();
      if (player.current === mounted) player.current = null;
      given.current = undefined;
    };
    // The player is built from these; everything else reaches it through `latest` or the effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, artboard, backend, fit, scale]);

  useIsoLayoutEffect(() => {
    const p = player.current;
    if (p === null) return;
    const changed = diffData(given.current, props.data);
    given.current = props.data;
    if (changed !== null) p.setData(changed);
  }, [props.data]);

  useEffect(() => {
    const p = player.current;
    if (p === null || props.autoplay === undefined) return;
    if (props.autoplay) p.play();
    else p.pause();
  }, [props.autoplay]);

  const box: CSSProperties = { ...(width === undefined ? null : { width }), ...(height === undefined ? null : { height }), ...style };
  return <div ref={container} data-griddle="" className={className} style={box} />;
}

/**
 * Renders a Griddle project. See the module comment for what remounts and what does not.
 */
export const Griddle = forwardRef<GriddleHandle, GriddleProps>(GriddleImpl);
Griddle.displayName = "Griddle";
