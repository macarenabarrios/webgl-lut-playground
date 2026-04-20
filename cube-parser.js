// cube-parser.js
//
// Parses a .cube file (plain text) and returns
// the LUT data as a Float32Array ready for the GPU.

/**
 * @param {string} content — raw contents of the .cube file
 * @returns {{ size: number, data: Float32Array }}
 */
function parseCubeFile(content) {
  const lines = content.split("\n");

  let size = 0;
  const rgbValues = [];

  for (const raw of lines) {
    const line = raw.trim();

    // Empty lines and comments
    if (line === "" || line.startsWith("#")) continue;

    // LUT size per axis (e.g. 32 → 32×32×32 entries)
    if (line.startsWith("LUT_3D_SIZE")) {
      size = parseInt(line.split(/\s+/)[1], 10);
      continue;
    }

    // Metadata we don't need
    if (
      line.startsWith("TITLE") ||
      line.startsWith("DOMAIN_MIN") ||
      line.startsWith("DOMAIN_MAX")
    ) {
      continue;
    }

    // Data line: "R G B" as three floats
    const parts = line.split(/\s+/);
    if (parts.length === 3) {
      rgbValues.push(
        parseFloat(parts[0]),
        parseFloat(parts[1]),
        parseFloat(parts[2]),
      );
    }
  }

  // Validation: size^3 entries × 3 channels = total expected floats
  const expectedLength = size ** 3 * 3;

  if (rgbValues.length !== expectedLength) {
    throw new Error(
      "LUT data mismatch: expected " +
        expectedLength +
        " values, found " +
        rgbValues.length,
    );
  }

  return {
    size,
    data: new Float32Array(rgbValues),
  };
}
