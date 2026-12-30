// Puts the board's models (asset-tooling's release `arcania-board`) into
// frontend/src/arcania/board/kit, where the build bundles them. The pin names
// a version by the checksum of its file list, so a new release changes
// nothing until the pin does.
import { mkdir, rm } from "node:fs/promises";
import { join } from "node:path";

const board = join(import.meta.dir, "../frontend/src/arcania/board");
const kit = join(board, "kit");
const pinText = await Bun.file(join(board, "arcania-board.pin.json")).text();
const pin: { filesUrl: string; filesSha256: string; files: string[] } =
  JSON.parse(pinText);
const sha256 = (data: string | Uint8Array) =>
  new Bun.CryptoHasher("sha256").update(data).digest("hex");

async function download(url: string, expected: string | undefined) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} returned HTTP ${response.status}`);
  const bytes = await response.bytes();
  if (sha256(bytes) !== expected)
    throw new Error(`${url} does not match ${expected ?? "the pinned list"}`);
  return bytes;
}

// The stamp is written last, so an interrupted download starts over.
const stamp = Bun.file(join(kit, "pin.sha256"));
if (!((await stamp.exists()) && (await stamp.text()) === sha256(pinText))) {
  const list = new TextDecoder().decode(
    await download(pin.filesUrl, pin.filesSha256),
  );
  const sums = new Map(
    list
      .trim()
      .split("\n")
      .map((line) => line.split(/\s+\*?/).reverse() as [string, string]),
  );
  await rm(kit, { recursive: true, force: true });
  await mkdir(kit, { recursive: true });
  await Promise.all(
    pin.files.map(async (name) =>
      Bun.write(
        join(kit, name),
        await download(new URL(name, pin.filesUrl).href, sums.get(name)),
      ),
    ),
  );
  await Bun.write(stamp, sha256(pinText));
}
