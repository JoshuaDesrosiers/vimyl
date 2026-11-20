import { addAsset, applyImage } from "@griddle/core";
import { app, dispatch, toast } from "./store";

/** Reads an image file as a data URL, scaling big photos down to 1400px. */
function readImage(file: File): Promise<string | null> {
  return new Promise((res) => {
    const fr = new FileReader();
    fr.onload = () => {
      const url = String(fr.result);
      if (file.type === "image/svg+xml" || file.type === "image/gif") return res(url);
      const im = new Image();
      im.onload = () => {
        const k = Math.min(1, 1400 / Math.max(im.width, im.height));
        const c = document.createElement("canvas");
        c.width = Math.round(im.width * k);
        c.height = Math.round(im.height * k);
        c.getContext("2d")?.drawImage(im, 0, 0, c.width, c.height);
        try {
          res(c.toDataURL(file.type === "image/png" ? "image/png" : "image/jpeg", 0.86));
        } catch {
          res(url);
        }
      };
      im.onerror = () => res(url);
      im.src = url;
    };
    fr.onerror = () => res(null);
    fr.readAsDataURL(file);
  });
}

/** Adds image files as assets; with a target element, puts the last one on it. */
export async function addFiles(files: FileList | File[], targetId: string | null): Promise<void> {
  const imgs = [...files].filter((f) => /^image\//.test(f.type));
  if (!imgs.length) {
    toast("Drop an image file");
    return;
  }
  let last: string | null = null;
  for (const f of imgs) {
    const url = await readImage(f);
    if (!url) continue;
    const r = addAsset(app.st, f.name.replace(/\.[^.]+$/, ""), url);
    dispatch(r);
    last = r.name;
  }
  if (last && targetId) dispatch(applyImage(app.st, [targetId], last));
}
