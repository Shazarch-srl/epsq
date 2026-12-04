/**
 * The Gromatica mark: a groma seen from above, the Roman surveyor's cross with a plumb line at
 * each arm. The same drawing as public/favicon.svg, coloured with tokens here.
 */
export function Brand() {
  return (
    <span className="brand">
      <svg viewBox="0 0 24 24" className="brand-mark" aria-hidden="true">
        <rect width="24" height="24" rx="6" className="brand-tile" />
        <path d="M12 6v12M6 12h12" className="brand-cross" />
        <g className="brand-plumbs">
          <circle cx="12" cy="5.5" r="2" />
          <circle cx="12" cy="18.5" r="2" />
          <circle cx="5.5" cy="12" r="2" />
          <circle cx="18.5" cy="12" r="2" />
        </g>
      </svg>
      Gromatica
    </span>
  );
}
