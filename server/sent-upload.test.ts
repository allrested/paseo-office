import { mkdtemp, mkdir, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import type { ChatImage } from "../shared/contracts.js";
import { readSentImage } from "./sent-image.js";
import { hostKeepsUploads, hostVersion, storeSentImages } from "./sent-upload.js";

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const image = (bytes: Buffer): ChatImage => ({
  mimeType: "image/jpeg",
  data: bytes.toString("base64"),
});

let home: string;
let uploads: string;

beforeEach(async () => {
  home = await mkdtemp(path.join(tmpdir(), "sent-upload-test-"));
  uploads = path.join(home, "uploads");
});

afterEach(async () => {
  await rm(home, { recursive: true, force: true });
});

describe("storeSentImages", () => {
  test("each image is kept in an upload folder of its own, as the host's composer keeps one", async () => {
    const kept = await storeSentImages([image(JPEG), image(JPEG)], uploads);
    expect(kept).toEqual([
      {
        type: "uploaded_file",
        role: "image",
        id: expect.stringMatching(/^upload_[0-9a-f-]{36}$/),
        fileName: "image-1.jpg",
        mimeType: "image/jpeg",
        size: JPEG.length,
        path: path.join(uploads, kept[0]!.id, "image-1.jpg"),
      },
      {
        type: "uploaded_file",
        role: "image",
        id: expect.stringMatching(/^upload_[0-9a-f-]{36}$/),
        fileName: "image-2.jpg",
        mimeType: "image/jpeg",
        size: JPEG.length,
        path: path.join(uploads, kept[1]!.id, "image-2.jpg"),
      },
    ]);
    expect(kept[0]!.id).not.toBe(kept[1]!.id);
    expect(await readFile(kept[0]!.path)).toEqual(JPEG);
    // Only the host's user reads a sent image.
    expect((await stat(kept[0]!.path)).mode & 0o777).toBe(0o600);
    expect((await stat(path.dirname(kept[0]!.path))).mode & 0o777).toBe(0o700);
  });

  test("the session's chat reads back what was kept", async () => {
    const [kept] = await storeSentImages([image(JPEG)], uploads);
    expect(await readSentImage(kept!.path, { temp: path.join(home, "tmp"), uploads })).toBe(
      `data:image/jpeg;base64,${JPEG.toString("base64")}`,
    );
  });

  test("bytes that are no image are refused, and the images before them are not left behind", async () => {
    await expect(
      storeSentImages([image(JPEG), image(Buffer.from("just text"))], uploads),
    ).rejects.toThrow("Not an image the chat can show");
    expect(await readdir(uploads)).toEqual([]);
  });
});

describe("hostVersion", () => {
  test("the version of the daemon's package the plugin was started from", async () => {
    const pkg = path.join(home, "node_modules", "@getpaseo", "server");
    const entry = path.join(pkg, "dist", "server", "plugins", "plugin-process.js");
    await mkdir(path.dirname(entry), { recursive: true });
    await writeFile(path.join(pkg, "dist", "package.json"), JSON.stringify({ type: "module" }));
    await writeFile(
      path.join(pkg, "package.json"),
      JSON.stringify({ name: "@getpaseo/server", version: "0.19.0" }),
    );
    expect(hostVersion(entry)).toBe("0.19.0");
  });

  test("null when the plugin was not started from the daemon's package", async () => {
    await writeFile(path.join(home, "package.json"), JSON.stringify({ name: "other" }));
    expect(hostVersion(path.join(home, "run.js"))).toBeNull();
    expect(hostVersion(undefined)).toBeNull();
  });
});

test("a host keeps uploads from Paseo 0.18.2 on", () => {
  expect(["0.18.2", "0.18.10", "0.19.0", "0.19.0-beta.1", "1.0.0"].map(hostKeepsUploads)).toEqual([
    true,
    true,
    true,
    true,
    true,
  ]);
  expect(["0.18.1", "0.17.4", "0.16.2", "nonsense", null].map(hostKeepsUploads)).toEqual([
    false,
    false,
    false,
    false,
    false,
  ]);
});
