import { useState } from "react";
import { Inspector } from "./Inspector.tsx";
import { ModelTree } from "./ModelTree.tsx";

/** Application frame. Regions follow docs/ux/guidelines.md. */
export function App() {
  const [selectedId, setSelectedId] = useState<number>();

  return (
    <div className="frame">
      <header className="change-set-bar">
        <span className="brand">Groma</span>
        <span className="muted">Read-only · no change set open</span>
        <kbd className="shortcut" title="Command bar">
          ⌘K
        </kbd>
      </header>

      <nav className="panel model-tree" aria-label="Model">
        <h2 className="panel-title">Model</h2>
        <ModelTree selectedId={selectedId} onSelect={setSelectedId} />
      </nav>

      <main className="viewport" aria-label="Viewport">
        <p className="empty">
          The 3D view will appear here once the renderer is chosen (ADR-0009).
        </p>
      </main>

      <aside className="panel inspector" aria-label="Inspector">
        <h2 className="panel-title">Inspector</h2>
        <Inspector featureId={selectedId} onSelect={setSelectedId} />
      </aside>

      <section className="panel findings" aria-label="Findings">
        <h2 className="panel-title">Findings</h2>
        <p className="empty">No findings. Validation runs on every change.</p>
      </section>
    </div>
  );
}
