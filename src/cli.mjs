#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const scriptDir = path.join(rootDir, "scripts");

main(process.argv.slice(2));

function main(argv) {
  const [command, ...rest] = argv;

  try {
    switch (command) {
      case "detect":
        printJson(detectAseprite());
        break;
      case "inspect":
        inspect(rest);
        break;
      case "import-frames":
        importFrames(rest);
        break;
      case "export-sheet":
        exportSheet(rest);
        break;
      case "help":
      case "--help":
      case "-h":
      case undefined:
        usage();
        break;
      default:
        throw new Error(`Unknown command: ${command}`);
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

function usage() {
  console.log(`Usage:
  aseprite-tools detect
  aseprite-tools inspect <file.aseprite|png> [--output report.json]
  aseprite-tools import-frames --output out.aseprite [--tag idle] [--duration 100] <frame.png>...
  aseprite-tools export-sheet <file.aseprite> --sheet out.png --data out.json [--tag idle]

Environment:
  ASEPRITE_BIN  Override the Aseprite binary path.
`);
}

function parseArgs(argv) {
  const flags = {};
  const positionals = [];

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (!token.startsWith("--")) {
      positionals.push(token);
      continue;
    }

    const withoutPrefix = token.slice(2);
    const equalsIndex = withoutPrefix.indexOf("=");
    if (equalsIndex !== -1) {
      const key = withoutPrefix.slice(0, equalsIndex);
      flags[key] = withoutPrefix.slice(equalsIndex + 1);
      continue;
    }

    const next = argv[i + 1];
    if (next && !next.startsWith("--")) {
      flags[withoutPrefix] = next;
      i += 1;
    } else {
      flags[withoutPrefix] = true;
    }
  }

  return { flags, positionals };
}

function detectAseprite() {
  const binary = findAsepriteBinary();
  const version = runAseprite(["--version"], { binary }).stdout.trim();
  return { binary, version };
}

function findAsepriteBinary() {
  const candidates = [
    process.env.ASEPRITE_BIN,
    ...pathCandidatesFromEnv(),
    "/Applications/Aseprite.app/Contents/MacOS/aseprite",
    path.join(os.homedir(), "Library/Application Support/Steam/steamapps/common/Aseprite/Aseprite.app/Contents/MacOS/aseprite")
  ].filter(Boolean);

  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }

  throw new Error("Aseprite binary not found. Set ASEPRITE_BIN to the full binary path.");
}

function pathCandidatesFromEnv() {
  const names = ["aseprite", "Aseprite"];
  return (process.env.PATH ?? "")
    .split(path.delimiter)
    .flatMap((dir) => names.map((name) => path.join(dir, name)));
}

function inspect(argv) {
  const { flags, positionals } = parseArgs(argv);
  const input = requireFile(positionals[0] ?? flags.input, "inspect requires an input file");
  const output = flags.output ? path.resolve(flags.output) : tempPath("aseprite-inspect", ".json");
  ensureParentDir(output);

  runLua("inspect.lua", { input, output });
  const report = JSON.parse(readFileSync(output, "utf8"));
  printJson(report);

  if (!flags.output) {
    rmSync(output, { force: true });
  }
}

function importFrames(argv) {
  const { flags, positionals } = parseArgs(argv);
  const output = requireValue(flags.output, "import-frames requires --output");
  const frames = normalizeFrames(flags.frames, positionals);
  const durationMs = Number(flags.duration ?? 100);

  if (!Number.isFinite(durationMs) || durationMs <= 0) {
    throw new Error("--duration must be a positive number of milliseconds");
  }

  const outputPath = path.resolve(output);
  const reportPath = flags.report ? path.resolve(flags.report) : tempPath("aseprite-import", ".json");
  const manifestPath = tempPath("aseprite-import-manifest", ".json");
  ensureParentDir(outputPath);
  ensureParentDir(reportPath);

  writeFileSync(manifestPath, JSON.stringify({
    output: outputPath,
    report: reportPath,
    frames,
    tag: flags.tag ?? null,
    layerName: flags.layer ?? "PixelLab",
    durationMs
  }, null, 2));

  try {
    runLua("import_frames.lua", { manifest: manifestPath });
    const report = JSON.parse(readFileSync(reportPath, "utf8"));
    printJson(report);
  } finally {
    rmSync(manifestPath, { force: true });
    if (!flags.report) {
      rmSync(reportPath, { force: true });
    }
  }
}

function exportSheet(argv) {
  const { flags, positionals } = parseArgs(argv);
  const input = requireFile(positionals[0] ?? flags.input, "export-sheet requires an input file");
  const sheet = path.resolve(requireValue(flags.sheet, "export-sheet requires --sheet"));
  const data = path.resolve(requireValue(flags.data, "export-sheet requires --data"));
  const sheetType = flags["sheet-type"] ?? "packed";
  const format = flags.format ?? "json-array";

  ensureParentDir(sheet);
  ensureParentDir(data);

  const args = [
    "-b",
    input,
    "--sheet",
    sheet,
    "--data",
    data,
    "--format",
    format,
    "--sheet-type",
    sheetType,
    "--list-layers",
    "--list-tags",
    "--list-slices"
  ];

  if (flags.tag) {
    args.push("--tag", String(flags.tag));
  }
  if (flags.layer) {
    args.push("--layer", String(flags.layer));
  }
  if (flags["split-layers"]) {
    args.push("--split-layers");
  }
  if (flags["split-tags"]) {
    args.push("--split-tags");
  }
  if (flags.trim) {
    args.push("--trim");
  }
  if (flags["merge-duplicates"]) {
    args.push("--merge-duplicates");
  }

  runAseprite(args);
  printJson({ input, sheet, data, sheetType, format });
}

function runLua(scriptName, params) {
  const scriptPath = path.join(scriptDir, scriptName);
  if (!existsSync(scriptPath)) {
    throw new Error(`Missing Lua script: ${scriptPath}`);
  }

  const args = ["-b"];
  for (const [key, value] of Object.entries(params)) {
    args.push("--script-param", `${key}=${String(value)}`);
  }
  args.push("--script", scriptPath);
  return runAseprite(args);
}

function runAseprite(args, options = {}) {
  const binary = options.binary ?? findAsepriteBinary();
  const result = spawnSync(binary, args, {
    cwd: process.cwd(),
    encoding: "utf8",
    maxBuffer: 20 * 1024 * 1024
  });

  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    const command = [binary, ...args].join(" ");
    const detail = [result.stdout, result.stderr].filter(Boolean).join("\n").trim();
    throw new Error(`Aseprite failed (${result.status}): ${command}${detail ? `\n${detail}` : ""}`);
  }

  return { stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
}

function normalizeFrames(framesFlag, positionals) {
  const frames = [
    ...(framesFlag ? String(framesFlag).split(",") : []),
    ...positionals
  ].filter(Boolean).map((frame) => requireFile(frame, `Frame does not exist: ${frame}`));

  if (frames.length === 0) {
    throw new Error("import-frames requires at least one frame path");
  }

  return frames;
}

function requireFile(value, message) {
  const resolved = path.resolve(requireValue(value, message));
  if (!existsSync(resolved)) {
    throw new Error(`${message}: ${resolved}`);
  }
  return resolved;
}

function requireValue(value, message) {
  if (value === undefined || value === null || value === "") {
    throw new Error(message);
  }
  return String(value);
}

function ensureParentDir(filePath) {
  mkdirSync(path.dirname(filePath), { recursive: true });
}

function tempPath(prefix, ext) {
  const dir = path.join(os.tmpdir(), "asperite-tools");
  mkdirSync(dir, { recursive: true });
  return path.join(dir, `${prefix}-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}${ext}`);
}

function printJson(value) {
  console.log(JSON.stringify(value, null, 2));
}
