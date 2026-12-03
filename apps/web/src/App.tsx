/**
 * Application frame. Regions follow docs/ux/guidelines.md; each shows an honest empty state
 * until it is implemented.
 */
export function App() {
  return (
    <div className="frame">
      <header className="change-set-bar">
        <span className="brand">Groma</span>
        <span className="muted">No database connected</span>
        <kbd className="shortcut" title="Command bar">
          ⌘K
        </kbd>
      </header>

      <nav className="panel model-tree" aria-label="Model">
        <h2 className="panel-title">Model</h2>
        <p className="empty">Connect a 3DCityDB v5 database to browse features by class.</p>
      </nav>

      <main className="viewport" aria-label="Viewport">
        <p className="empty">The 3D view will appear here once an area is loaded.</p>
      </main>

      <aside className="panel inspector" aria-label="Inspector">
        <h2 className="panel-title">Inspector</h2>
        <p className="empty">Select a feature to see its properties, sources and history.</p>
      </aside>

      <section className="panel findings" aria-label="Findings">
        <h2 className="panel-title">Findings</h2>
        <p className="empty">No findings. Validation runs on every change.</p>
      </section>
    </div>
  );
}
