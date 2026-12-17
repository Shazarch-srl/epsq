/** Lengths as EPSq states them. */

/** `m` metres rounded to the centimetre, -0 read as 0 so a point on a base says 0. */
export const toCentimetre = (m: number) => Math.round(m * 100) / 100 || 0;
