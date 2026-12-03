/** Placeholder lines shown while a panel loads (skeletons, not spinners). */
export function Skeleton(props: { readonly lines: number }) {
  return (
    <div className="skeleton" role="status" aria-busy="true" aria-label="Loading">
      {Array.from({ length: Math.max(1, props.lines) }, (_, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: static placeholders never reorder.
        <div key={i} className="skeleton-line" />
      ))}
    </div>
  );
}

/** Error with its cause and the next step. */
export function ErrorState(props: {
  readonly what: string;
  readonly message: string;
  readonly retry: () => void;
}) {
  return (
    <div className="error-state" role="alert">
      <p>
        <span aria-hidden="true">⚠ </span>
        Could not load {props.what}: {props.message}
      </p>
      <button type="button" className="link-button" onClick={props.retry}>
        Try again
      </button>
    </div>
  );
}
