import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app/App";
import { createEditor } from "./app/create-editor";

const root = document.getElementById("root");
if (root === null) throw new Error("index.html has no #root");
const editor = createEditor(window);
// The e2e tests and the console reach the editor through this one handle; it has no effect on the page itself.
(window as unknown as { __griddle: unknown }).__griddle = editor;
createRoot(root).render(
  <StrictMode>
    <App editor={editor} />
  </StrictMode>,
);
