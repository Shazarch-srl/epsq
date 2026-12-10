import { SEVERITY, useOpenFindings, worst } from "../findings.tsx";

const ORDER = ["error", "warning", "info"] as const;

/**
 * What the finding tints in the 3D view mean, and the way to the findings themselves: the count
 * leads to the change set's list, where each finding names its feature and can be acted on.
 */
export function FindingsLegend(props: { readonly onShowFindings: () => void }) {
  const findings = useOpenFindings();
  const severities = new Set([...findings.values()].map(worst));
  const count = [...findings.values()].reduce((sum, list) => sum + list.length, 0);
  if (count === 0) return null;
  return (
    <ul
      className="viewport-overlay viewport-status-action viewport-legend"
      aria-label="Open findings in the 3D view"
    >
      <li>
        <button
          type="button"
          className="link-button"
          onClick={props.onShowFindings}
          title="Features with open findings are tinted by the most severe. Show the findings in the change set"
        >
          {count} open finding{count === 1 ? "" : "s"}
        </button>
      </li>
      {ORDER.filter((s) => severities.has(s)).map((s) => (
        <li key={s}>
          <span className={`swatch mark-${s}`} aria-hidden="true" />
          {SEVERITY[s]}
        </li>
      ))}
    </ul>
  );
}
