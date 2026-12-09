/**
 * The model's textures (ADR-0025), by appearance theme: the person chooses the one the 3D view
 * draws. Textures are laid on walls from their facade images, in a change set.
 */
import { useResource } from "./api.ts";
import type { TextureTheme } from "./api-types.ts";
import { Term } from "./help.tsx";
import { Section } from "./inspector-parts.tsx";
import { useReferenceView } from "./reference-view.tsx";
import { ErrorState } from "./states.tsx";

/** The textures section of the model panel; `version` bumps with every commit. */
export function Textures(props: { readonly version: number }) {
  const themes = useResource<TextureTheme[]>(
    "/textures/themes",
    "Loading the texture themes",
    props.version,
  );
  const { textureTheme, showTextures } = useReferenceView();
  const list = themes?.status === "ok" ? themes.data : [];
  const shown = (theme: string | null) => textureTheme?.theme === theme;
  return (
    <Section
      id="textures"
      icon="facade-image"
      title="Textures"
      count={list.length > 0 ? list.length : undefined}
      explain={
        <>
          Images on the model's surfaces, part of the model and exported with it, grouped in themes.
          Choose the theme the 3D view draws. <Term topic="texture">More</Term>
        </>
      }
    >
      {themes?.status === "error" && (
        <ErrorState what="texture themes" message={themes.message} retry={themes.retry} />
      )}
      {themes?.status === "ok" && list.length === 0 && (
        <p className="muted section-empty">
          No textures yet. Lay a facade image on a wall as a texture from the wall's inspector.
        </p>
      )}
      {list.length > 0 && (
        <fieldset className="choice">
          <legend>Drawn in the 3D view</legend>
          <label className="choice-option">
            <input
              type="radio"
              name="texture-theme"
              checked={textureTheme === undefined}
              onChange={() => showTextures(undefined)}
            />
            None
          </label>
          {list.map(({ theme, features }) => (
            <label key={theme ?? ""} className="choice-option">
              <input
                type="radio"
                name="texture-theme"
                checked={shown(theme)}
                onChange={() => showTextures({ theme })}
              />
              {theme ?? "Without a theme"}{" "}
              <span className="muted">
                {features} {features === 1 ? "feature" : "features"}
              </span>
            </label>
          ))}
        </fieldset>
      )}
    </Section>
  );
}
