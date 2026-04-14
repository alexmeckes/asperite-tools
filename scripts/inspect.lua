local input = app.params.input
local output = app.params.output

if input == nil or input == "" then
  error("missing script parameter: input")
end

if output == nil or output == "" then
  error("missing script parameter: output")
end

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

local function ani_dir_name(direction)
  if direction == AniDir.FORWARD then
    return "forward"
  elseif direction == AniDir.REVERSE then
    return "reverse"
  elseif direction == AniDir.PING_PONG then
    return "ping-pong"
  elseif direction == AniDir.PING_PONG_REVERSE then
    return "ping-pong-reverse"
  end

  return tostring(direction)
end

local function alpha_for_pixel(color_mode, pixel, transparent_color)
  if color_mode == ColorMode.RGB then
    return app.pixelColor.rgbaA(pixel)
  elseif color_mode == ColorMode.GRAY then
    return app.pixelColor.grayaA(pixel)
  elseif color_mode == ColorMode.INDEXED then
    if pixel == transparent_color then
      return 0
    end
    return 255
  end

  return 255
end

local function layer_report(layer)
  local report = {
    name = layer.name,
    visible = layer.isVisible,
    opacity = layer.opacity,
    isBackground = layer.isBackground,
    isEditable = layer.isEditable,
    isGroup = layer.isGroup,
    isImage = layer.isImage,
    isTilemap = layer.isTilemap
  }

  if layer.layers ~= nil and #layer.layers > 0 then
    report.layers = {}
    for _, child in ipairs(layer.layers) do
      table.insert(report.layers, layer_report(child))
    end
  end

  return report
end

local sprite = Sprite{ fromFile=input }
local transparent_color = sprite.transparentColor
local distinct_colors = {}
local non_transparent_pixels = 0
local partial_alpha_pixels = 0

for _, cel in ipairs(sprite.cels) do
  for pixel in cel.image:pixels() do
    local value = pixel()
    local alpha = alpha_for_pixel(sprite.colorMode, value, transparent_color)
    if alpha > 0 then
      distinct_colors[tostring(value)] = true
      non_transparent_pixels = non_transparent_pixels + 1
      if alpha < 255 then
        partial_alpha_pixels = partial_alpha_pixels + 1
      end
    end
  end
end

local distinct_color_count = 0
for _ in pairs(distinct_colors) do
  distinct_color_count = distinct_color_count + 1
end

local layers = {}
for _, layer in ipairs(sprite.layers) do
  table.insert(layers, layer_report(layer))
end

local frames = {}
for index, frame in ipairs(sprite.frames) do
  table.insert(frames, {
    index = index,
    durationMs = math.floor((frame.duration * 1000) + 0.5)
  })
end

local tags = {}
for _, tag in ipairs(sprite.tags) do
  table.insert(tags, {
    name = tag.name,
    fromFrame = tag.fromFrame.frameNumber,
    toFrame = tag.toFrame.frameNumber,
    direction = ani_dir_name(tag.aniDir)
  })
end

local slices = {}
for _, slice in ipairs(sprite.slices) do
  local bounds = slice.bounds
  local slice_report = {
    name = slice.name,
    x = bounds.x,
    y = bounds.y,
    width = bounds.width,
    height = bounds.height
  }

  if slice.pivot ~= nil then
    slice_report.pivot = {
      x = slice.pivot.x,
      y = slice.pivot.y
    }
  end

  table.insert(slices, slice_report)
end

local report = {
  input = input,
  width = sprite.width,
  height = sprite.height,
  colorMode = color_mode_name(sprite.colorMode),
  frameCount = #sprite.frames,
  layerCount = #sprite.layers,
  celCount = #sprite.cels,
  tagCount = #sprite.tags,
  sliceCount = #sprite.slices,
  paletteCount = #sprite.palettes,
  distinctColorCount = distinct_color_count,
  nonTransparentPixels = non_transparent_pixels,
  partialAlphaPixels = partial_alpha_pixels,
  layers = layers,
  frames = frames,
  tags = tags,
  slices = slices
}

local file = assert(io.open(output, "w"))
file:write(json.encode(report))
file:close()

sprite:close()
