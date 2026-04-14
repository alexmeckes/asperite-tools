local manifest_path = app.params.manifest

if manifest_path == nil or manifest_path == "" then
  error("missing script parameter: manifest")
end

local function read_file(path)
  local file = assert(io.open(path, "r"))
  local content = file:read("*a")
  file:close()
  return content
end

local manifest = json.decode(read_file(manifest_path))
local frames = manifest.frames

local function color_mode_name(mode)
  if mode == ColorMode.RGB then
    return "rgb"
  elseif mode == ColorMode.GRAY then
    return "grayscale"
  elseif mode == ColorMode.INDEXED then
    return "indexed"
  elseif mode == ColorMode.TILEMAP then
    return "tilemap"
  end

  return tostring(mode)
end

if frames == nil or #frames == 0 then
  error("manifest.frames must contain at least one frame")
end

local duration_seconds = (manifest.durationMs or 100) / 1000
local first_image = Image{ fromFile=frames[1] }
local sprite = Sprite(first_image.width, first_image.height, first_image.colorMode)
local layer = sprite.layers[1]
layer.name = manifest.layerName or "PixelLab"

local first_cel = sprite:newCel(layer, 1, first_image, Point(0, 0))
sprite.frames[1].duration = duration_seconds

for index = 2, #frames do
  local image = Image{ fromFile=frames[index] }
  if image.width ~= sprite.width or image.height ~= sprite.height then
    error("frame dimensions do not match first frame: " .. frames[index])
  end
  if image.colorMode ~= sprite.colorMode then
    error("frame color mode does not match first frame: " .. frames[index])
  end

  local frame = sprite:newEmptyFrame(index)
  frame.duration = duration_seconds
  sprite:newCel(layer, index, image, Point(0, 0))
end

if manifest.tag ~= nil and manifest.tag ~= "" then
  local tag = sprite:newTag(1, #frames)
  tag.name = manifest.tag
end

sprite:saveAs(manifest.output)

local report = {
  output = manifest.output,
  frameCount = #frames,
  width = sprite.width,
  height = sprite.height,
  colorMode = color_mode_name(sprite.colorMode),
  layer = layer.name,
  tag = manifest.tag,
  durationMs = manifest.durationMs or 100
}

local file = assert(io.open(manifest.report, "w"))
file:write(json.encode(report))
file:close()

sprite:close()
