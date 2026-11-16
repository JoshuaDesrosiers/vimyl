import { Griddle } from "@griddle/react";

export function App() {
  return (
    <main style={{ fontFamily: "monospace", padding: 24 }}>
      <h1>Griddle Editor</h1>
      <p>Draw, nine-slice and wire state machines for pixel UI.</p>
      <Griddle src="" />
    </main>
  );
}
