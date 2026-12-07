import { createContext, type ReactNode, useCallback, useContext, useEffect, useState } from "react";

type Begin = (label: string) => () => void;

const BeginActivity = createContext<Begin | undefined>(undefined);
const ActiveLabels = createContext<readonly string[]>([]);

/** Share one monitor across the editor without rerendering callers as activities change. */
export function ActivityProvider({ children }: { readonly children: ReactNode }) {
  const [active, setActive] = useState<ReadonlyMap<symbol, string>>(new Map());
  const begin = useCallback<Begin>((label) => {
    const id = Symbol();
    // Let quick updates finish without a flash or a live announcement.
    const timer = setTimeout(() => setActive((current) => new Map(current).set(id, label)), 150);
    return () => {
      clearTimeout(timer);
      setActive((current) => {
        if (!current.has(id)) return current;
        const remaining = new Map(current);
        remaining.delete(id);
        return remaining;
      });
    };
  }, []);

  return (
    <BeginActivity.Provider value={begin}>
      <ActiveLabels.Provider value={[...new Set(active.values())]}>
        {children}
      </ActiveLabels.Provider>
    </BeginActivity.Provider>
  );
}

/** Start an activity and get its cleanup, including for aborted or superseded work. */
export function useBeginActivity(): Begin {
  const begin = useContext(BeginActivity);
  if (begin === undefined) throw new Error("Missing ActivityProvider");
  return begin;
}

/** Report an existing pending state for as long as it is relevant to the view. */
export function usePendingActivity(label: string, pending: boolean): void {
  const begin = useBeginActivity();
  useEffect(() => (pending ? begin(label) : undefined), [begin, label, pending]);
}

/** Follow work until it settles, including on failure. */
export function useTrackActivity() {
  const begin = useBeginActivity();
  return useCallback(
    async <T,>(label: string, work: () => Promise<T>): Promise<T> => {
      const end = begin(label);
      try {
        return await work();
      } finally {
        end();
      }
    },
    [begin],
  );
}

/** Show current work in the scene without taking focus or intercepting the pointer. */
export function ActivityMonitor() {
  const labels = useContext(ActiveLabels);
  const shown = labels.slice(-3);
  const other = labels.length - shown.length;
  return (
    <div role="status" className={labels.length === 0 ? undefined : "activity-monitor"}>
      {labels.length > 0 && (
        <>
          <div className="progress-bar" aria-hidden="true" />
          <ul>
            {shown.map((label) => (
              <li key={label}>{label}…</li>
            ))}
            {other > 0 && <li className="muted">+{other} more</li>}
          </ul>
        </>
      )}
    </div>
  );
}
