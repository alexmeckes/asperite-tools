---
name: aseprite-pixel-pipeline
description: Use Aseprite Tools to package, inspect, validate, and export PixelLab-generated pixel-art assets through Aseprite CLI/Lua automation and MCP tools. Use when the user needs .aseprite source files, animation tags, spritesheet JSON, palette/alpha inspection, or production-ready game asset export after PixelLab generation.
---

# Aseprite Pixel Pipeline

Use this skill when PixelLab or another generator has produced PNG frames and the work now needs Aseprite's deterministic production layer.

## Tool Boundary

- Use PixelLab for generation, style matching, inpainting, rotation, raw edits, character creation, and tileset/object generation.
- Use Aseprite Tools for `.aseprite` source packaging, animation tags, frame durations, layer naming, alpha/color inspection, and spritesheet/JSON export.
- Keep `.aseprite` files as editable source artifacts and exported PNG/JSON files as engine-facing outputs.

## Preferred MCP Flow

1. Call `detect_aseprite` before the first Aseprite operation in a new environment.
2. Use `import_frames_to_aseprite` for ordered PNG frames:
   - pass absolute or workspace-relative frame paths
   - set `tag` to the animation name, such as `idle`, `walk`, or `attack`
   - set `durationMs` explicitly when timing matters
   - keep the default layer name `PixelLab` unless the asset has a clearer source layer
3. Use `inspect_aseprite_file` after import and before claiming success.
4. Use `export_aseprite_sheet` for engine-facing PNG/JSON outputs.
5. Inspect or summarize the exported JSON when engine import metadata matters.

## Validation Rules

- Verify frame count, tag range, layer name, and frame duration after import.
- Treat partial-alpha counts, unexpected color counts, or missing tags as follow-up work.
- For spritesheets, verify the output PNG and JSON paths exist and JSON metadata includes expected `frames`, `meta.frameTags`, and `meta.layers`.
- If MCP is unavailable, run the equivalent CLI commands from the plugin root:
  - `npm run aseprite-tools -- detect`
  - `npm run aseprite-tools -- inspect <file>`
  - `npm run aseprite-tools -- import-frames --output <out.aseprite> --tag <tag> <frames...>`
  - `npm run aseprite-tools -- export-sheet <file.aseprite> --sheet <out.png> --data <out.json>`

## Stop Conditions

Stop when the editable `.aseprite` source, exported sheet, exported metadata, and validation evidence are all present. Do not leave results only as temporary PixelLab remote assets.
