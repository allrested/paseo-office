import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import type { ChatImage, SentUpload } from "../shared/contracts.js";
import { imageType } from "./sent-image.js";

/**
 * The version of the Paseo daemon this plugin runs under, or null when it cannot be told. The
 * daemon starts the plugin from a file of its own package (`@getpaseo/server`), and the SDK has
 * no call that says the version.
 */
export function hostVersion(entry: string | undefined = process.argv[1]): string | null {
  let folder = entry ? path.dirname(entry) : "";
  while (folder && folder !== path.dirname(folder)) {
    try {
      const { name, version } = JSON.parse(
        readFileSync(path.join(folder, "package.json"), "utf8"),
      ) as { name?: unknown; version?: unknown };
      if (name === "@getpaseo/server") return typeof version === "string" ? version : null;
    } catch {
      // No package.json here: the folder above may have it.
    }
    folder = path.dirname(folder);
  }
  return null;
}

/**
 * Whether the host keeps a sent image as an upload and names it in the message's row: Paseo
 * 0.18.2 and later. An older host hands an upload to the agent as a file path in words.
 */
export function hostKeepsUploads(version: string | null): boolean {
  const match = /^(\d+)\.(\d+)\.(\d+)/.exec(version ?? "");
  if (!match) return false;
  const [major, minor, patch] = match.slice(1).map(Number);
  if (major !== 0) return major > 0;
  return minor > 18 || (minor === 18 && patch >= 2);
}

const EXTENSIONS: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp",
};

/**
 * Keeps each image where the host keeps the ones its own composer uploads,
 * `<Paseo home>/uploads/upload_<uuid>/<name>`, and gives what a send names them by. The host
 * then stores them in the message's row, so every chat draws them; an image sent as bytes
 * reaches the agent and is shown nowhere (getpaseo/paseo#4556). The SDK has no upload call:
 * the host takes any file of its uploads folder. Nothing is kept when one image fails.
 */
export async function storeSentImages(
  images: readonly ChatImage[],
  uploads: string,
): Promise<SentUpload[]> {
  const kept: SentUpload[] = [];
  try {
    for (const [index, image] of images.entries()) {
      const bytes = Buffer.from(image.data, "base64");
      const mimeType = imageType(bytes);
      if (!mimeType) throw new Error("Not an image the chat can show");
      const id = `upload_${randomUUID()}`;
      const fileName = `image-${index + 1}.${EXTENSIONS[mimeType]}`;
      const file = path.join(uploads, id, fileName);
      await mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
      kept.push({
        type: "uploaded_file",
        role: "image",
        id,
        fileName,
        mimeType,
        size: bytes.length,
        path: file,
      });
      await writeFile(file, bytes, { flag: "wx", mode: 0o600 });
    }
    return kept;
  } catch (error) {
    await Promise.all(
      kept.map(({ path: file }) => rm(path.dirname(file), { recursive: true, force: true })),
    );
    throw error;
  }
}
