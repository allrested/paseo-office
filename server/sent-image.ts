import { constants } from "node:fs";
import { open, realpath, type FileHandle } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** The largest image the session's chat loads; a larger one stays in the workspace chat. */
export const SENT_IMAGE_BYTES = 8 * 1024 * 1024;

const TYPES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
};
// What the daemon writes for a sent image: a folder of its own under the temp folder, and the
// image's SHA-256 as the file's name.
const FOLDER = /^paseo-attachments-[A-Za-z0-9_-]+$/;
const NAME = /^[0-9a-f]{64}\.(png|jpe?g|gif|webp)$/;
// Paseo 0.18.2 and later: `<Paseo home>/uploads/upload_<uuid>/<the sender's file name>`.
const UPLOAD = /^upload_[0-9a-f-]+$/;

/** Where the daemon keeps sent images: its temp folder, and its uploads folder if it has one. */
export interface SentImageRoots {
  temp: string;
  uploads?: string;
}

/**
 * The daemon's copy of an image sent with a message, as a data URL. `source` is the file URL an
 * older daemon gave or the upload's path a newer one gives. Only such a copy is read: any other
 * path, a link out of the folder, or a file over the limit gives null.
 */
export async function readSentImage(
  source: string,
  roots: SentImageRoots = { temp: tmpdir() },
): Promise<string | null> {
  try {
    if (!source.startsWith("file://")) return await readUpload(source, roots.uploads);
    const file = fileURLToPath(source);
    const folder = path.dirname(file);
    const name = path.basename(file);
    if (!NAME.test(name) || !FOLDER.test(path.basename(folder))) return null;
    const root = await realpath(roots.temp);
    const real = await realpath(file);
    if (real !== path.join(root, path.basename(folder), name)) return null;
    const handle = await open(real, "r");
    try {
      const bytes = await readWithinLimit(handle);
      return bytes && dataUrl(TYPES[name.slice(name.lastIndexOf(".") + 1)], bytes);
    } finally {
      await handle.close();
    }
  } catch {
    return null;
  }
}

/** An upload is one file directly in one `upload_*` folder of the uploads folder. */
async function readUpload(file: string, uploads: string | undefined): Promise<string | null> {
  if (!uploads || !path.isAbsolute(file)) return null;
  const root = await realpath(uploads);
  const real = await realpath(file);
  const [folder, name, ...deeper] = path.relative(root, real).split(path.sep);
  if (!folder || !name || deeper.length || !UPLOAD.test(folder)) return null;
  // The path was resolved above; refusing a link here closes the gap until it is opened.
  const handle = await open(real, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  try {
    const bytes = await readWithinLimit(handle);
    // The name is the sender's, so the kind is read from the file.
    const type = bytes && imageType(bytes);
    return bytes && type ? dataUrl(type, bytes) : null;
  } finally {
    await handle.close();
  }
}

async function readWithinLimit(handle: FileHandle): Promise<Buffer | null> {
  const stats = await handle.stat();
  if (!stats.isFile() || stats.size === 0 || stats.size > SENT_IMAGE_BYTES) return null;
  return handle.readFile();
}

export function imageType(bytes: Buffer): string | null {
  if (bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])))
    return "image/png";
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  const head = bytes.subarray(0, 12).toString("latin1");
  if (head.startsWith("GIF87a") || head.startsWith("GIF89a")) return "image/gif";
  if (head.startsWith("RIFF") && head.slice(8) === "WEBP") return "image/webp";
  return null;
}

function dataUrl(type: string, bytes: Buffer): string {
  return `data:${type};base64,${bytes.toString("base64")}`;
}
