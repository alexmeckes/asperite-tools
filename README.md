# Aseprite Tools

Local Codex plugin and MCP server for packaging generated pixel art through Aseprite. It turns PNG frames into editable `.aseprite` source files, inspects sprite metadata, and exports deterministic spritesheets plus JSON metadata for game engines.

## What It Does

- Detects the local Aseprite binary.
- Imports ordered PNG frames into a tagged `.aseprite` file.
- Inspects `.aseprite` or PNG files for dimensions, frames, layers, tags, slices, palette count, alpha stats, and color count.
- Exports spritesheets and Aseprite JSON metadata.
- Exposes the same operations as MCP tools for Codex workflows.

## Requirements

- Node.js 20 or newer.
- Aseprite installed locally.
- Optional: set `ASEPRITE_BIN` if Aseprite is not in a standard location.

The wrapper checks common macOS install paths, including:

```sh
/Applications/Aseprite.app/Contents/MacOS/aseprite
```

## Quick Start

```sh
npm run aseprite-tools -- detect
npm run aseprite-tools -- inspect path/to/file.aseprite
npm run aseprite-tools -- import-frames --output out/hero.aseprite --tag idle frame-1.png frame-2.png
npm run aseprite-tools -- export-sheet out/hero.aseprite --sheet out/hero.png --data out/hero.json
```

## MCP Server

Run the server directly:

```sh
npm run mcp
```

The plugin manifest points at `.mcp.json`, which exposes:

- `detect_aseprite`
- `inspect_aseprite_file`
- `import_frames_to_aseprite`
- `export_aseprite_sheet`

## Codex Skill

The bundled `aseprite-pixel-pipeline` skill describes when to use PixelLab versus Aseprite:

- PixelLab handles generation, inpainting, rotation, style matching, and raw pixel-art edits.
- Aseprite Tools handles editable source files, animation tags, frame durations, layer naming, alpha/color inspection, and spritesheet export.

## Tests

```sh
npm run test:functional
npm run test:mcp
```

The functional test creates temporary PNG frames, imports them into a tagged `.aseprite` file, inspects the generated source, exports a spritesheet and JSON metadata, then asserts frame count, tag metadata, color/alpha stats, and sheet dimensions.

Run Aseprite-backed tests serially. Some local Aseprite builds can fail or hang when multiple headless Aseprite processes start at the same time.

## Project Layout

```text
.codex-plugin/               Codex plugin manifest
.mcp.json                    MCP server registration
scripts/                     Aseprite Lua automation
skills/                      Codex skill instructions
src/                         CLI and MCP server implementation
test/                        Functional smoke tests
```
