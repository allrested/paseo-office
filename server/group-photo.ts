import { GroupPhotoSchema } from "../shared/contracts.js";

/** The office photo is 480 × 360; the recap picture is 288 × 360, the card's 4:5. */
const SIZES: readonly (readonly [width: number, height: number])[] = [
  [480, 360],
  [288, 360],
];

/** Check the JPEG's frame size before keeping or broadcasting a client's data URL. */
export function isOfficePhoto(data: string): boolean {
  if (!GroupPhotoSchema.safeParse(data).success) return false;
  const encoded = data.slice("data:image/jpeg;base64,".length);
  const image = Buffer.from(encoded, "base64");
  if (
    image.length < 16 ||
    image.toString("base64") !== encoded ||
    image.readUInt16BE(image.length - 2) !== 0xffd9
  )
    return false;
  let framed = false;
  for (let at = 2; at + 4 <= image.length; ) {
    if (image[at] !== 0xff) return false;
    if (image[at + 1] === 0xff) {
      at++;
      continue;
    }
    const marker = image[at + 1];
    const length = image.readUInt16BE(at + 2);
    if (length < 2 || at + 2 + length > image.length - 2) return false;
    if (marker === 0xda) return framed && length >= 6 && at + 2 + length < image.length - 2;
    if (marker === 0xc0 || marker === 0xc2) {
      if (
        framed ||
        length < 11 ||
        image[at + 4] !== 8 ||
        !SIZES.some(
          ([width, height]) =>
            image.readUInt16BE(at + 5) === height && image.readUInt16BE(at + 7) === width,
        )
      )
        return false;
      framed = true;
    }
    at += length + 2;
  }
  return false;
}

export const PHOTOS_PER_MINUTE = 6;
export const PHOTO_LIMIT_TEXT = "Too many photos in a minute. Try again shortly.";
const MINUTE_MS = 60_000;

/** Counts the photos kept, in memory, over the host: a restart starts the minute again. */
export function createPhotoLimit(now: () => number) {
  let kept: { at: number; id: string }[] = [];
  const recent = () => {
    kept = kept.filter((photo) => photo.at > now() - MINUTE_MS);
    return kept;
  };
  return {
    /** A retry of a photo kept in this minute is not another photo. */
    has: (id: string): boolean => recent().some((photo) => photo.id === id),
    full: (): boolean => recent().length >= PHOTOS_PER_MINUTE,
    record(id: string): void {
      kept.push({ at: now(), id });
    },
  };
}
