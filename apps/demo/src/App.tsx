import { Griddle } from "@griddle/react";

export function App() {
  return (
    <main style={{ fontFamily: "monospace", padding: 24 }}>
      <h1>Griddle Demo</h1>
      <p>Pixel UI bound to live data.</p>
      <Griddle src="" />
    </main>
  );
}
