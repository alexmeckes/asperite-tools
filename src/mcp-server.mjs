#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const cliPath = path.join(rootDir, "src", "cli.mjs");
const serverInfo = {
  name: "aseprite-tools",
  version: "0.1.0"
};

const tools = [
  {
    name: "detect_aseprite",
    description: "Detect the local Aseprite binary and return its version.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {}
    },
    run: () => runCli(["detect"])
  },
  {
    name: "inspect_aseprite_file",
    description: "Inspect a PNG, .aseprite, or .ase file using Aseprite's Lua API and return structured metadata.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["input"],
      properties: {
        input: {
          type: "string",
          description: "Absolute or workspace-relative path to the file to inspect."
        }
      }
    },
    run: ({ input }) => runCli(["inspect", requirePath(input, "input")])
  },
  {
    name: "import_frames_to_aseprite",
    description: "Import PNG frames into a tagged .aseprite source file with a single layer and consistent frame duration.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["frames", "output"],
      properties: {
        frames: {
          type: "array",
          minItems: 1,
          items: { type: "string" },
          description: "PNG frame paths in animation order."
        },
        output: {
          type: "string",
          description: "Output .aseprite path."
        },
        tag: {
          type: "string",
          description: "Optional animation tag name, such as idle or walk."
        },
        layer: {
          type: "string",
          description: "Layer name to use. Defaults to PixelLab."
        },
        durationMs: {
          type: "number",
          description: "Frame duration in milliseconds. Defaults to 100."
        }
      }
    },
    run: (args) => {
      const frames = Array.isArray(args.frames) ? args.frames : [];
      if (frames.length === 0) {
        throw new Error("frames must contain at least one path");
      }

      const cliArgs = [
        "import-frames",
        "--output",
        requireValue(args.output, "output"),
        "--duration",
        String(args.durationMs ?? 100)
      ];

      if (args.tag) {
        cliArgs.push("--tag", String(args.tag));
      }
      if (args.layer) {
        cliArgs.push("--layer", String(args.layer));
      }

      cliArgs.push(...frames.map((frame) => requirePath(frame, "frame")));
      return runCli(cliArgs);
    }
  },
  {
    name: "export_aseprite_sheet",
    description: "Export an Aseprite file to a spritesheet PNG plus JSON metadata using Aseprite's native exporter.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["input", "sheet", "data"],
      properties: {
        input: {
          type: "string",
          description: "Input .aseprite or .ase file."
        },
        sheet: {
          type: "string",
          description: "Output spritesheet PNG path."
        },
        data: {
          type: "string",
          description: "Output JSON metadata path."
        },
        tag: {
          type: "string",
          description: "Optional animation tag to export."
        },
        layer: {
          type: "string",
          description: "Optional layer to export."
        },
        sheetType: {
          type: "string",
          enum: ["horizontal", "vertical", "rows", "columns", "packed"],
          description: "Aseprite sheet packing mode. Defaults to packed."
        },
        trim: {
          type: "boolean",
          description: "Trim frames during export."
        },
        mergeDuplicates: {
          type: "boolean",
          description: "Merge duplicate frames during export."
        }
      }
    },
    run: (args) => {
      const cliArgs = [
        "export-sheet",
        requirePath(args.input, "input"),
        "--sheet",
        requireValue(args.sheet, "sheet"),
        "--data",
        requireValue(args.data, "data")
      ];

      if (args.tag) {
        cliArgs.push("--tag", String(args.tag));
      }
      if (args.layer) {
        cliArgs.push("--layer", String(args.layer));
      }
      if (args.sheetType) {
        cliArgs.push("--sheet-type", String(args.sheetType));
      }
      if (args.trim) {
        cliArgs.push("--trim");
      }
      if (args.mergeDuplicates) {
        cliArgs.push("--merge-duplicates");
      }

      return runCli(cliArgs);
    }
  }
];

const toolsByName = new Map(tools.map((tool) => [tool.name, tool]));
let readBuffer = Buffer.alloc(0);

process.stdin.on("data", (chunk) => {
  readBuffer = Buffer.concat([readBuffer, chunk]);
  handleBufferedMessages();
});

process.stdin.on("end", () => {
  process.exit(0);
});

function handleBufferedMessages() {
  while (true) {
    const separatorIndex = readBuffer.indexOf("\r\n\r\n");
    if (separatorIndex === -1) {
      return;
    }

    const header = readBuffer.slice(0, separatorIndex).toString("utf8");
    const lengthMatch = /content-length:\s*(\d+)/i.exec(header);
    if (!lengthMatch) {
      throw new Error("Missing Content-Length header");
    }

    const contentLength = Number(lengthMatch[1]);
    const bodyStart = separatorIndex + 4;
    const bodyEnd = bodyStart + contentLength;
    if (readBuffer.length < bodyEnd) {
      return;
    }

    const body = readBuffer.slice(bodyStart, bodyEnd).toString("utf8");
    readBuffer = readBuffer.slice(bodyEnd);
    handleMessage(JSON.parse(body));
  }
}

function handleMessage(message) {
  if (!message || message.jsonrpc !== "2.0") {
    return;
  }

  if (message.id === undefined) {
    return;
  }

  try {
    const result = dispatch(message.method, message.params ?? {});
    sendMessage({ jsonrpc: "2.0", id: message.id, result });
  } catch (error) {
    sendMessage({
      jsonrpc: "2.0",
      id: message.id,
      error: {
        code: error.code ?? -32603,
        message: error.message
      }
    });
  }
}

function dispatch(method, params) {
  switch (method) {
    case "initialize":
      return {
        protocolVersion: params.protocolVersion ?? "2024-11-05",
        capabilities: {
          tools: {}
        },
        serverInfo
      };
    case "ping":
      return {};
    case "tools/list":
      return {
        tools: tools.map(({ name, description, inputSchema }) => ({
          name,
          description,
          inputSchema
        }))
      };
    case "tools/call":
      return callTool(params);
    default: {
      const error = new Error(`Method not found: ${method}`);
      error.code = -32601;
      throw error;
    }
  }
}

function callTool(params) {
  const toolName = params.name;
  const tool = toolsByName.get(toolName);
  if (!tool) {
    const error = new Error(`Unknown tool: ${toolName}`);
    error.code = -32602;
    throw error;
  }

  const result = tool.run(params.arguments ?? {});
  return {
    content: [
      {
        type: "text",
        text: JSON.stringify(result, null, 2)
      }
    ],
    structuredContent: result
  };
}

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
    const detail = [result.stdout, result.stderr].filter(Boolean).join("\n").trim();
    throw new Error(`Aseprite tool command failed: ${args.join(" ")}${detail ? `\n${detail}` : ""}`);
  }

  return JSON.parse(result.stdout);
}

function requirePath(value, name) {
  const resolved = path.resolve(rootDir, requireValue(value, name));
  if (!existsSync(resolved)) {
    throw new Error(`${name} path does not exist: ${resolved}`);
  }
  return resolved;
}

function requireValue(value, name) {
  if (value === undefined || value === null || value === "") {
    throw new Error(`${name} is required`);
  }
  return String(value);
}

function sendMessage(message) {
  const json = JSON.stringify(message);
  const bytes = Buffer.byteLength(json, "utf8");
  process.stdout.write(`Content-Length: ${bytes}\r\n\r\n${json}`);
}
