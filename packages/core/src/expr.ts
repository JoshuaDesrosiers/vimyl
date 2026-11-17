/**
 * Expression compiler.
 *
 * Turns a `.grd` expression (`Player.hp / 100`, `"SCORE {Player.score}"`, `a and not b`)
 * into a tree of closures built once at load. Evaluating allocates nothing except the
 * string a template produces. `deps` collects every view model property the expression reads,
 * which is what dirty tracking keys on.
 */
import type { Expr, PathExprNode } from "@griddle/lang";
import type { ViewModelInstance, VmValue } from "./viewmodel";

/** One view model property read by an expression. */
export interface PathDep {
  vm: ViewModelInstance;
  index: number;
}

/** A compiled expression. */
export type Evaluator = () => VmValue;

/** Resolves paths while compiling. */
export interface PathResolver {
  resolve(path: PathExprNode): PathDep | null;
  /** Compiles a path that is not a view model property (a node input such as `btn.hovered`), or returns `null`. */
  input?(path: PathExprNode): Evaluator | null;
}

function num(v: VmValue): number {
  return typeof v === "number" ? v : typeof v === "boolean" ? (v ? 1 : 0) : Number(v);
}

function truthy(v: VmValue): boolean {
  return typeof v === "string" ? v.length > 0 : Boolean(v);
}

function show(v: VmValue): string {
  return typeof v === "number" && Object.is(v, -0) ? "0" : String(v);
}

/** Division and remainder by zero give 0, so a bad binding never puts NaN or Infinity on screen. */
function finite(n: number): number {
  return Number.isFinite(n) ? n : 0;
}

/**
 * Compiles an expression.
 *
 * @example
 * const deps: PathDep[] = [];
 * const hpFraction = compileExpr(parse("hp / 100"), resolver, deps);
 * hpFraction(); // 0.72
 */
export function compileExpr(expr: Expr, ctx: PathResolver, deps: PathDep[]): Evaluator {
  switch (expr.kind) {
    case "num":
    case "bool":
    case "str": {
      const v = expr.value;
      return () => v;
    }
    case "path": {
      const read = ctx.input?.(expr);
      if (read) return read;
      const dep = ctx.resolve(expr);
      if (dep === null) return () => 0;
      if (!deps.some((d) => d.vm === dep.vm && d.index === dep.index)) deps.push(dep);
      const { vm, index } = dep;
      if (vm.props[index]!.type === "trigger") return () => vm.fired[index] === 1;
      return () => vm.values[index]!;
    }
    case "unary": {
      const inner = compileExpr(expr.operand, ctx, deps);
      return expr.op === "not" ? () => !truthy(inner()) : () => -num(inner());
    }
    case "template": {
      const parts = expr.parts.map((p) => (p.kind === "text" ? p.value : compileExpr(p.path, ctx, deps)));
      return () => {
        let out = "";
        for (let i = 0; i < parts.length; i++) {
          const p = parts[i]!;
          out += typeof p === "string" ? p : show(p());
        }
        return out;
      };
    }
    case "binary": {
      const l = compileExpr(expr.left, ctx, deps);
      const r = compileExpr(expr.right, ctx, deps);
      switch (expr.op) {
        case "or":
          return () => truthy(l()) || truthy(r());
        case "and":
          return () => truthy(l()) && truthy(r());
        case "==":
          return () => l() === r();
        case "!=":
          return () => l() !== r();
        case "<":
          return () => num(l()) < num(r());
        case "<=":
          return () => num(l()) <= num(r());
        case ">":
          return () => num(l()) > num(r());
        case ">=":
          return () => num(l()) >= num(r());
        case "+":
          return () => {
            const a = l();
            const b = r();
            return typeof a === "string" || typeof b === "string" ? show(a) + show(b) : num(a) + num(b);
          };
        case "-":
          return () => num(l()) - num(r());
        case "*":
          return () => num(l()) * num(r());
        case "/":
          return () => finite(num(l()) / num(r()));
        case "%":
          return () => finite(num(l()) % num(r()));
      }
    }
  }
}
