import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";

const rootDir = path.resolve(import.meta.dirname, "..");
const serverPath = path.join(rootDir, "src", "mcp-server.mjs");
const workDir = mkdtempSync(path.join(os.tmpdir(), "aseprite-tools-mcp-"));
const frameOne = path.join(workDir, "frame-1.png");
const frameTwo = path.join(workDir, "frame-2.png");
const asepriteFile = path.join(workDir, "mcp-smoke.aseprite");
const sheetFile = path.join(workDir, "mcp-smoke.png");
const dataFile = path.join(workDir, "mcp-smoke.json");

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

async function run() {
  const client = new McpTestClient(serverPath);

  try {
    await client.start();

    const initialized = await client.request("initialize", {
      protocolVersion: "2024-11-05",
      capabilities: {},
      clientInfo: {
        name: "aseprite-tools-functional-test",
        version: "0.1.0"
      }
    });
    assert(initialized.serverInfo.name === "aseprite-tools", "initialize should return server info");

    const listed = await client.request("tools/list", {});
    const toolNames = listed.tools.map((tool) => tool.name);
    for (const expected of ["detect_aseprite", "inspect_aseprite_file", "import_frames_to_aseprite", "export_aseprite_sheet"]) {
      assert(toolNames.includes(expected), `tools/list should include ${expected}`);
    }

    const detected = await callTool(client, "detect_aseprite", {});
    assert(detected.version.includes("Aseprite"), "detect_aseprite should return the Aseprite version");

    const imported = await callTool(client, "import_frames_to_aseprite", {
      frames: [frameOne, frameTwo],
      output: asepriteFile,
      tag: "idle",
      durationMs: 120
    });
    assert(imported.frameCount === 2, "import_frames_to_aseprite should import 2 frames");
    assert(existsSync(asepriteFile), "import_frames_to_aseprite should create an .aseprite file");

    const inspected = await callTool(client, "inspect_aseprite_file", {
      input: asepriteFile
    });
    assert(inspected.tags[0].name === "idle", "inspect_aseprite_file should report the idle tag");
    assert(inspected.frames.every((frame) => frame.durationMs === 120), "inspect_aseprite_file should preserve durations");

    const exported = await callTool(client, "export_aseprite_sheet", {
      input: asepriteFile,
      sheet: sheetFile,
      data: dataFile,
      tag: "idle"
    });
    assert(exported.sheet === sheetFile, "export_aseprite_sheet should report the sheet path");
    assert(existsSync(sheetFile), "export_aseprite_sheet should create a PNG sheet");
    assert(existsSync(dataFile), "export_aseprite_sheet should create JSON metadata");

    const metadata = JSON.parse(readFileSync(dataFile, "utf8"));
    assert(metadata.meta.frameTags[0].name === "idle", "export metadata should include the idle tag");

    console.log(JSON.stringify({
      ok: true,
      workDir,
      asepriteFile,
      sheetFile,
      dataFile
    }, null, 2));
  } finally {
    await client.stop();
  }
}

async function callTool(client, name, args) {
  const response = await client.request("tools/call", {
    name,
    arguments: args
  });

  if (response.structuredContent) {
    return response.structuredContent;
  }

  return JSON.parse(response.content[0].text);
}

class McpTestClient {
  constructor(serverPath) {
    this.serverPath = serverPath;
    this.nextId = 1;
    this.buffer = Buffer.alloc(0);
    this.pending = new Map();
  }

  async start() {
    this.child = spawn(process.execPath, [this.serverPath], {
      cwd: rootDir,
      stdio: ["pipe", "pipe", "pipe"]
    });

    this.child.stdout.on("data", (chunk) => {
      this.buffer = Buffer.concat([this.buffer, chunk]);
      this.drainMessages();
    });

    this.child.stderr.on("data", (chunk) => {
      process.stderr.write(chunk);
    });

    this.child.on("exit", (code) => {
      for (const { reject } of this.pending.values()) {
        reject(new Error(`MCP server exited with code ${code}`));
      }
      this.pending.clear();
    });
  }

  request(method, params) {
    const id = this.nextId;
    this.nextId += 1;
    const message = {
      jsonrpc: "2.0",
      id,
      method,
      params
    };

    const promise = new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
    });

    this.write(message);
    return promise;
  }

  write(message) {
    const json = JSON.stringify(message);
    const length = Buffer.byteLength(json, "utf8");
    this.child.stdin.write(`Content-Length: ${length}\r\n\r\n${json}`);
  }

  drainMessages() {
    while (true) {
      const separatorIndex = this.buffer.indexOf("\r\n\r\n");
      if (separatorIndex === -1) {
        return;
      }

      const header = this.buffer.slice(0, separatorIndex).toString("utf8");
      const match = /content-length:\s*(\d+)/i.exec(header);
      assert(match, "MCP response should include Content-Length");

      const length = Number(match[1]);
      const bodyStart = separatorIndex + 4;
      const bodyEnd = bodyStart + length;
      if (this.buffer.length < bodyEnd) {
        return;
      }

      const body = this.buffer.slice(bodyStart, bodyEnd).toString("utf8");
      this.buffer = this.buffer.slice(bodyEnd);
      const message = JSON.parse(body);
      const pending = this.pending.get(message.id);
      if (!pending) {
        continue;
      }

      this.pending.delete(message.id);
      if (message.error) {
        pending.reject(new Error(message.error.message));
      } else {
        pending.resolve(message.result);
      }
    }
  }

  async stop() {
    if (!this.child) {
      return;
    }

    this.child.stdin.end();
    await new Promise((resolve) => {
      this.child.once("exit", resolve);
      setTimeout(() => {
        if (!this.child.killed) {
          this.child.kill();
        }
        resolve();
      }, 1000);
    });
  }
}

await run();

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
