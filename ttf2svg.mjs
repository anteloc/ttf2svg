import * as opentype from "opentype.js"
import { writeFileSync, mkdirSync } from "node:fs"
import { resolve, basename, extname } from "node:path"

const args = process.argv.slice(2)
if (args.length < 2) {
  console.error(
    "Usage: node ttf2svg.mjs <path-to-ttf> <destination-dir> [text]",
  )
  process.exit(1)
}

const [ttfArg, destArg, textArg] = args
const ttfPath = resolve(ttfArg)
const destDir = resolve(destArg)

const font = opentype.loadSync(ttfPath)

const fontName = font.names.fontFamily?.en ?? basename(ttfPath, extname(ttfPath))

// Strip whitespace so filenames are clean (e.g. "DejaVu Sans Mono" → "DejaVuSansMono")
const safeFont = fontName.replace(/\s+/g, "")

mkdirSync(destDir, { recursive: true })

const upm = font.unitsPerEm
const ascender = font.ascender
const descender = font.descender // negative value
const height = ascender - descender

// ---------------------------------------------------------------------------
// Helper: render a string of text into a single SVG
// ---------------------------------------------------------------------------
const renderTextSVG = (text) => {
  const pathElements = []
  let x = 0

  // Track the actual visual bounding box across all glyphs so that
  // right-leaning / italic glyphs (e.g. Zapfino) are never clipped.
  let bboxMinX = 0
  let bboxMaxX = 0

  for (const char of text) {
    const glyph = font.charToGlyph(char)
    const advance = glyph?.advanceWidth ?? upm / 2

    if (glyph && glyph.advanceWidth) {
      const path = glyph.getPath(x, ascender, upm)
      const bb = path.getBoundingBox()
      bboxMinX = Math.min(bboxMinX, bb.x1)
      bboxMaxX = Math.max(bboxMaxX, bb.x2)
      pathElements.push(path.toSVG(4))
    }

    x += advance
  }

  // Use the visual bounding box width, falling back to advance-width total.
  const viewX = Math.floor(bboxMinX)
  const viewW = Math.ceil(Math.max(x, bboxMaxX)) - viewX

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewX} 0 ${viewW} ${height}">`,
    ...pathElements.map((el) => `  ${el}`),
    `</svg>`,
  ].join("\n")
}

// ---------------------------------------------------------------------------
// Helper: build a safe filename stem from arbitrary text, preserving the
// distinction between uppercase and lowercase letters so that 'A' and 'a'
// never map to the same filename (important on case-insensitive filesystems).
// Lowercase letters get a "_lc" suffix; everything else stays as-is.
// For multi-char text we use a sanitized form (no collision risk in context).
// ---------------------------------------------------------------------------
const textToFileStem = (text) => {
  if (text.length === 1) {
    const c = text[0]
    if (c >= "a" && c <= "z") return `${c}_lc`
    return c
  }
  // Multi-char: replace non-alphanumeric runs with "_", trim edges.
  return text
    .replace(/[^a-zA-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
}

// ---------------------------------------------------------------------------
// Mode A: single text → one SVG
// ---------------------------------------------------------------------------
if (textArg !== undefined) {
  const svg = renderTextSVG(textArg)
  const stem = textToFileStem(textArg)
  const filename = `${safeFont}-${stem}.svg`
  writeFileSync(`${destDir}/${filename}`, svg, "utf8")
  console.log(`✓ wrote ${destDir}/${filename}  [font: ${fontName}]`)
  process.exit(0)
}

// ---------------------------------------------------------------------------
// Mode B: no text → emit one SVG per char in A-Z a-z 0-9
// ---------------------------------------------------------------------------
const CHARS = [
  ..."ABCDEFGHIJKLMNOPQRSTUVWXYZ",
  ..."abcdefghijklmnopqrstuvwxyz",
  ..."0123456789",
]

let written = 0

for (const char of CHARS) {
  const glyph = font.charToGlyph(char)
  if (!glyph || !glyph.advanceWidth) {
    console.warn(`  skipping '${char}' — no glyph found`)
    continue
  }

  const advanceWidth = glyph.advanceWidth
  const path = glyph.getPath(0, ascender, upm)
  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${advanceWidth} ${height}">`,
    `  ${path.toSVG(4)}`,
    `</svg>`,
  ].join("\n")

  // Lowercase letters get "_lc" suffix to avoid case-collision on macOS
  const isLower = char >= "a" && char <= "z"
  const fileSuffix = isLower ? `${char}_lc` : char
  const filename = `${safeFont}-${fileSuffix}.svg`

  writeFileSync(`${destDir}/${filename}`, svg, "utf8")
  written++
}

console.log(`✓ wrote ${written} SVG files to ${destDir}  [font: ${fontName}]`)
