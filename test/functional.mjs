import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";

const rootDir = path.resolve(import.meta.dirname, "..");
const cliPath = path.join(rootDir, "src", "cli.mjs");
const workDir = mkdtempSync(path.join(os.tmpdir(), "aseprite-tools-functional-"));

const frameOne = path.join(workDir, "frame-1.png");
const frameTwo = path.join(workDir, "frame-2.png");
const asepriteFile = path.join(workDir, "smoke.aseprite");
const sheetFile = path.join(workDir, "smoke.png");
const dataFile = path.join(workDir, "smoke.json");

writeFileSync(frameOne, createPng(4, 4, [
  255, 0, 0, 255, 255, 0, 0, 255, 0, 0, 0, 0, 0, 0, 0, 0,
  255, 0, 0, 255, 255, 255, 0, 255, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 255, 255, 0, 0, 255, 255,
  0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 255, 255, 0, 0, 255, 255
]));

writeFileSync(frameTwo, createPng(4, 4, [
  0, 0, 0, 0, 0, 255, 0, 255, 0, 255, 0, 255, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 255, 0, 255, 0, 255, 0, 255, 0, 0, 0, 0,
  255, 0, 255, 255, 255, 0, 255, 255, 0, 0, 0, 0, 0, 0, 0, 0,
  255, 0, 255, 255, 255, 0, 255, 255, 0, 0, 0, 0, 0, 0, 0, 0
]));

const detect = runCli(["detect"]);
assert(detect.version.includes("Aseprite"), "detect should report Aseprite version");

const imported = runCli([
  "import-frames",
  "--output",
  asepriteFile,
  "--tag",
  "idle",
  "--duration",
  "120",
  frameOne,
  frameTwo
]);

assert(imported.output === asepriteFile, "import should report the output path");
assert(imported.frameCount === 2, "import should report 2 frames");
assert(imported.width === 4 && imported.height === 4, "import should keep frame dimensions");
assert(imported.tag === "idle", "import should tag the animation");
assert(existsSync(asepriteFile), "import should create an .aseprite file");

const inspected = runCli(["inspect", asepriteFile]);
assert(inspected.frameCount === 2, "inspect should report 2 frames");
assert(inspected.layerCount === 1, "inspect should report 1 layer");
assert(inspected.layers[0].name === "PixelLab", "inspect should report the PixelLab layer");
assert(inspected.tags[0].name === "idle", "inspect should report the idle tag");
assert(inspected.tags[0].fromFrame === 1, "inspect tag should start at frame 1");
assert(inspected.tags[0].toFrame === 2, "inspect tag should end at frame 2");
assert(inspected.frames.every((frame) => frame.durationMs === 120), "inspect should preserve frame duration");
assert(inspected.distinctColorCount === 5, "inspect should count 5 non-transparent colors");
assert(inspected.partialAlphaPixels === 0, "inspect should report no partial alpha pixels");

const exported = runCli([
  "export-sheet",
  asepriteFile,
  "--sheet",
  sheetFile,
  "--data",
  dataFile,
  "--tag",
  "idle"
]);

assert(exported.sheet === sheetFile, "export should report the sheet path");
assert(exported.data === dataFile, "export should report the data path");
assert(existsSync(sheetFile), "export should create a spritesheet PNG");
assert(existsSync(dataFile), "export should create metadata JSON");

const metadata = JSON.parse(readFileSync(dataFile, "utf8"));
assert(metadata.frames.length === 2, "metadata should include 2 frames");
assert(metadata.meta.size.w === 8 && metadata.meta.size.h === 4, "metadata should describe an 8x4 packed sheet");
assert(metadata.meta.frameTags[0].name === "idle", "metadata should include the idle tag");
assert(metadata.meta.layers[0].name === "PixelLab", "metadata should include the PixelLab layer");

console.log(JSON.stringify({
  ok: true,
  workDir,
  asepriteFile,
  sheetFile,
  dataFile
}, null, 2));

function runCli(args) {
  const result = spawnSync(process.execPath, [cliPath, ...args], {
    cwd: rootDir,
    encoding: "utf8",
    maxBuffer: 20 * 1024 * 1024
  });

  if (result.error) {
    throw result.error;
  }

  if (result.status !== 0) {
    throw new Error(`Command failed: ${args.join(" ")}\n${result.stdout}\n${result.stderr}`);
  }

  try {
    return JSON.parse(result.stdout);
  } catch (error) {
    throw new Error(`Expected JSON from command: ${args.join(" ")}\n${result.stdout}`);
  }
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

function createPng(width, height, rgbaPixels) {
  const rows = [];
  for (let y = 0; y < height; y += 1) {
    rows.push(Buffer.from([0]));
    rows.push(Buffer.from(rgbaPixels.slice(y * width * 4, (y + 1) * width * 4)));
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    createChunk("IHDR", ihdr),
    createChunk("IDAT", zlib.deflateSync(Buffer.concat(rows))),
    createChunk("IEND")
  ]);
}

function createChunk(type, data = Buffer.alloc(0)) {
  const typeBytes = Buffer.from(type, "ascii");
  const chunk = Buffer.alloc(12 + data.length);
  chunk.writeUInt32BE(data.length, 0);
  typeBytes.copy(chunk, 4);
  data.copy(chunk, 8);
  chunk.writeUInt32BE(crc32(Buffer.concat([typeBytes, data])), 8 + data.length);
  return chunk;
}

function crc32(buffer) {
  let crc = ~0;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
  }
  return ~crc >>> 0;
}
