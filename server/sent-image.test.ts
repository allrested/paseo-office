import { mkdtemp, mkdir, rm, symlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { tmpdir } from "node:os";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { readSentImage, SENT_IMAGE_BYTES } from "./sent-image.js";

const NAME = `${"a".repeat(64)}.png`;
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);

describe("readSentImage", () => {
  let root: string;
  let folder: string;

  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), "sent-image-test-"));
    folder = path.join(root, "paseo-attachments-AbC123");
    await mkdir(folder);
    await writeFile(path.join(folder, NAME), PNG);
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  const url = (...parts: string[]) => pathToFileURL(path.join(root, ...parts)).href;

  test("the daemon's copy of a sent image comes back as a data URL", async () => {
    expect(await readSentImage(url("paseo-attachments-AbC123", NAME), { temp: root })).toBe(
      `data:image/png;base64,${PNG.toString("base64")}`,
    );
  });

  test("a jpg copy is served as image/jpeg", async () => {
    const name = `${"b".repeat(64)}.jpg`;
    await writeFile(path.join(folder, name), PNG);
    expect(await readSentImage(url("paseo-attachments-AbC123", name), { temp: root })).toBe(
      `data:image/jpeg;base64,${PNG.toString("base64")}`,
    );
  });

  test("a file outside the daemon's attachment folders is refused", async () => {
    await mkdir(path.join(root, "other"));
    await writeFile(path.join(root, "other", NAME), PNG);
    await writeFile(path.join(root, NAME), PNG);
    expect(await readSentImage(url("other", NAME), { temp: root })).toBeNull();
    expect(await readSentImage(url(NAME), { temp: root })).toBeNull();
    expect(
      await readSentImage(url("paseo-attachments-AbC123", "..", "other", NAME), { temp: root }),
    ).toBeNull();
  });

  test("a name the daemon would not have written is refused", async () => {
    await writeFile(path.join(folder, "notes.png"), PNG);
    await writeFile(path.join(folder, `${"a".repeat(64)}.svg`), PNG);
    expect(
      await readSentImage(url("paseo-attachments-AbC123", "notes.png"), { temp: root }),
    ).toBeNull();
    expect(
      await readSentImage(url("paseo-attachments-AbC123", `${"a".repeat(64)}.svg`), { temp: root }),
    ).toBeNull();
  });

  test("a link that leaves the attachment folder is refused", async () => {
    const secret = path.join(root, "secret.png");
    await writeFile(secret, PNG);
    const name = `${"c".repeat(64)}.png`;
    await symlink(secret, path.join(folder, name));
    expect(await readSentImage(url("paseo-attachments-AbC123", name), { temp: root })).toBeNull();
  });

  test("a missing file, another scheme and an oversized file give nothing", async () => {
    expect(
      await readSentImage(url("paseo-attachments-AbC123", `${"d".repeat(64)}.png`), { temp: root }),
    ).toBeNull();
    expect(await readSentImage("https://example.com/a.png", { temp: root })).toBeNull();
    expect(await readSentImage("not a url", { temp: root })).toBeNull();
    const name = `${"e".repeat(64)}.png`;
    await writeFile(path.join(folder, name), Buffer.alloc(SENT_IMAGE_BYTES + 1));
    expect(await readSentImage(url("paseo-attachments-AbC123", name), { temp: root })).toBeNull();
  });
});
describe("readSentImage, an upload of Paseo 0.18.2 and later", () => {
  const PNG_FILE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
  const JPEG_FILE = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
  const GIF_FILE = Buffer.from("GIF89a123", "latin1");
  const WEBP_FILE = Buffer.from("RIFF\0\0\0\0WEBPVP8 ", "latin1");
  const ID = "upload_3f0c9c1e-58a4-4c57-9c3e-0c1d0b7a2f11";
  let home: string;
  let uploads: string;
  let roots: { temp: string; uploads: string };

  beforeEach(async () => {
    home = await mkdtemp(path.join(tmpdir(), "sent-image-home-"));
    uploads = path.join(home, "uploads");
    await mkdir(path.join(uploads, ID), { recursive: true });
    roots = { temp: path.join(home, "tmp"), uploads };
  });

  afterEach(async () => {
    await rm(home, { recursive: true, force: true });
  });

  const put = async (name: string, bytes: Buffer, id = ID) => {
    await mkdir(path.join(uploads, id), { recursive: true });
    const file = path.join(uploads, id, name);
    await writeFile(file, bytes);
    return file;
  };

  test("the upload's path gives the image, its type read from the file itself", async () => {
    expect(await readSentImage(await put("Screenshot 1.png", PNG_FILE), roots)).toBe(
      `data:image/png;base64,${PNG_FILE.toString("base64")}`,
    );
    // The name is the sender's, so it does not say what the file holds.
    expect(await readSentImage(await put("photo", JPEG_FILE), roots)).toBe(
      `data:image/jpeg;base64,${JPEG_FILE.toString("base64")}`,
    );
    expect(await readSentImage(await put("a.gif", GIF_FILE), roots)).toBe(
      `data:image/gif;base64,${GIF_FILE.toString("base64")}`,
    );
    expect(await readSentImage(await put("a.webp", WEBP_FILE), roots)).toBe(
      `data:image/webp;base64,${WEBP_FILE.toString("base64")}`,
    );
  });

  test("a file that is not one of the four image kinds is refused", async () => {
    expect(await readSentImage(await put("notes.png", Buffer.from("just text")), roots)).toBeNull();
    expect(await readSentImage(await put("empty.png", Buffer.alloc(0)), roots)).toBeNull();
  });

  test("a path that is not a file of one upload's folder is refused", async () => {
    const outside = path.join(home, "secret.png");
    await writeFile(outside, PNG_FILE);
    await writeFile(path.join(uploads, "loose.png"), PNG_FILE);
    await mkdir(path.join(uploads, ID, "deep"));
    await writeFile(path.join(uploads, ID, "deep", "a.png"), PNG_FILE);
    expect(await readSentImage(outside, roots)).toBeNull();
    expect(await readSentImage(path.join(uploads, "loose.png"), roots)).toBeNull();
    expect(await readSentImage(path.join(uploads, ID, "deep", "a.png"), roots)).toBeNull();
    expect(await readSentImage(path.join(uploads, ID, "..", "..", "secret.png"), roots)).toBeNull();
    expect(await readSentImage(await put("a.png", PNG_FILE, "other-folder"), roots)).toBeNull();
    expect(await readSentImage("uploads/a.png", roots)).toBeNull();
  });

  test("a link out of the uploads folder is refused", async () => {
    const outside = path.join(home, "secret.png");
    await writeFile(outside, PNG_FILE);
    const link = path.join(uploads, ID, "link.png");
    await symlink(outside, link);
    expect(await readSentImage(link, roots)).toBeNull();
  });

  test("a missing upload, an oversized one, and a host without an uploads folder give nothing", async () => {
    expect(await readSentImage(path.join(uploads, ID, "gone.png"), roots)).toBeNull();
    const big = Buffer.concat([PNG_FILE, Buffer.alloc(SENT_IMAGE_BYTES)]);
    expect(await readSentImage(await put("big.png", big), roots)).toBeNull();
    const file = await put("a.png", PNG_FILE);
    expect(await readSentImage(file, { temp: roots.temp })).toBeNull();
    expect(
      await readSentImage(file, { temp: roots.temp, uploads: path.join(home, "none") }),
    ).toBeNull();
  });
});
