import { WorkerScriptBuilder, type WorkerLike } from "./script-build";
import type { PlayDeps } from "./session";

/** The play session's dependencies in a real page: the script compiler runs in a module worker (`build.worker.ts`). */
export function browserPlayDeps(): PlayDeps {
  return {
    builder: new WorkerScriptBuilder(() => new Worker(new URL("./build.worker.ts", import.meta.url), { type: "module" }) as unknown as WorkerLike),
  };
}
