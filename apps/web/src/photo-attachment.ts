/**
 * A photo attached to a question for the Assistant (ADR-0037): read in the browser and sent as
 * a JPEG no larger than the models read, so the size the model is told is the one it sees.
 */

/** A photo ready to send with a question, and its preview. */
export interface AttachedPhoto {
  readonly name: string;
  readonly type: "image/jpeg";
  /** The JPEG, base64. */
  readonly data: string;
  readonly width: number;
  readonly height: number;
  /** The JPEG as a data URL, to show. */
  readonly preview: string;
}

/** The longest side (px) a photo is sent with: what the models read in detail. */
const LONGEST = 2000;

/** The photo in `file`, made ready to send; or why it cannot be. */
export async function attachPhoto(
  file: File,
): Promise<
  | { readonly ok: true; readonly photo: AttachedPhoto }
  | { readonly ok: false; readonly message: string }
> {
  if (!file.type.startsWith("image/")) {
    return { ok: false, message: `${file.name} is not a photo: attach a JPEG, PNG or WebP image.` };
  }
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    return { ok: false, message: `${file.name} could not be read as an image.` };
  }
  const scale = Math.min(1, LONGEST / Math.max(bitmap.width, bitmap.height));
  const [width, height] = [Math.round(bitmap.width * scale), Math.round(bitmap.height * scale)];
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (context === null) throw new Error("A canvas without a 2D context");
  context.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  const preview = canvas.toDataURL("image/jpeg", 0.9);
  const data = preview.slice(preview.indexOf(",") + 1);
  return { ok: true, photo: { name: file.name, type: "image/jpeg", data, width, height, preview } };
}
