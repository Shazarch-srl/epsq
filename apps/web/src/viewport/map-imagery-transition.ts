import type { Drape, ImageryLayer } from "./viewport.ts";

/** Keep each previous layer until all its replacement drapes are ready. */
export function transitionMapImagery(
  previous: readonly ImageryLayer[],
  shown: readonly { readonly id: string; readonly opacity: number }[],
  planned: readonly {
    readonly layer: { readonly id: string };
    readonly within?: Drape["within"];
  }[],
  settled: readonly (Drape | undefined)[],
): ImageryLayer[] {
  return shown.map((layer) => {
    const indices = planned.flatMap((item, i) => (item.layer.id === layer.id ? [i] : []));
    const old = previous.find((item) => item.id === layer.id);
    if (
      old !== undefined &&
      old.drapes.length > 0 &&
      (indices.length === 0 || indices.some((i) => settled[i] === undefined))
    ) {
      return { ...layer, drapes: old.drapes };
    }
    return {
      ...layer,
      drapes: indices.flatMap((i) => {
        const drape = settled[i];
        if (drape === undefined) return [];
        const within = planned[i]?.within;
        return [within === undefined ? drape : { ...drape, within }];
      }),
    };
  });
}
