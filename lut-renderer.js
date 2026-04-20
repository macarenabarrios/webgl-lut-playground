// lut-renderer.js

// -------------------------------------------------
// Step 1: GL context
// -------------------------------------------------

/**
 * @param {HTMLCanvasElement} canvas
 * @returns {WebGL2RenderingContext}
 */
function createGLContext(canvas) {
  let gl = canvas.getContext("webgl2");
  if (!gl) throw new Error("WebGL2 not supported");
  return gl;
}

// -------------------------------------------------
// Step 2: Shader compilation
// -------------------------------------------------

/**
 * Compiles a single shader (vertex or fragment).
 *
 * @param {WebGL2RenderingContext} gl
 * @param {number} type — gl.VERTEX_SHADER or gl.FRAGMENT_SHADER
 * @param {string} source — GLSL source code
 * @returns {WebGLShader}
 */
function compileShader(gl, type, source) {
  const shader = gl.createShader(type); // Creates an empty shader object in the GPU
  gl.shaderSource(shader, source); // Pass the GLSL source code to the shader object
  gl.compileShader(shader); // Compiles the shader source code into GPU machine code

  // Check for compilation errors and throw if any
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error("Shader compilation failed:\n" + log);
  }

  return shader;
}

/**
 * Links a vertex and fragment shader into a program.
 *
 * @param {WebGL2RenderingContext} gl
 * @param {WebGLShader} vertexShader
 * @param {WebGLShader} fragmentShader
 * @returns {WebGLProgram}
 */
function createProgram(gl, vertexShader, fragmentShader) {
  const program = gl.createProgram();
  gl.attachShader(program, vertexShader);
  gl.attachShader(program, fragmentShader);
  gl.linkProgram(program);

  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(program);
    gl.deleteProgram(program);
    throw new Error("Program linking failed:\n" + log);
  }

  return program;
}

// The GLSL source code for both shaders (constant strings)

const VERTEX_SHADER_SOURCE = `#version 300 es
in vec2 a_position;
in vec2 a_texCoord;
out vec2 v_texCoord;

void main() {
  gl_Position = vec4(a_position, 0.0, 1.0);
  v_texCoord = a_texCoord;
}`;

const FRAGMENT_SHADER_SOURCE = `#version 300 es
precision highp float;
precision highp sampler3D;
in vec2 v_texCoord;
uniform sampler2D u_image;
uniform sampler3D u_lut;
out vec4 outColor;

void main() {
  vec4 originalColor = texture(u_image, v_texCoord);
  vec3 correctedColor = texture(u_lut, originalColor.rgb).rgb;
  outColor = vec4(correctedColor, originalColor.a);
}`;

/**
 * Compiles both shaders and links them into a program.
 *
 * @param {WebGL2RenderingContext} gl
 * @returns {WebGLProgram}
 */
function createLUTProgram(gl) {
  const vertexShader = compileShader(
    gl,
    gl.VERTEX_SHADER,
    VERTEX_SHADER_SOURCE,
  );
  const fragmentShader = compileShader(
    gl,
    gl.FRAGMENT_SHADER,
    FRAGMENT_SHADER_SOURCE,
  );
  return createProgram(gl, vertexShader, fragmentShader);
}

/**
 * Uploads an image to the GPU as a 2D texture.
 *
 * @param {WebGL2RenderingContext} gl
 * @param {HTMLImageElement} image
 * @returns {WebGLTexture}
 */
function loadTexture(gl, image) {
  const texture = gl.createTexture();

  gl.bindTexture(gl.TEXTURE_2D, texture);

  // Upload the image pixels to the GPU
  gl.texImage2D(
    gl.TEXTURE_2D,
    0, // mipmap level (0 = base, no mipmaps)
    gl.RGBA, // internal format: 4 channels
    gl.RGBA, // source format: matches internal
    gl.UNSIGNED_BYTE, // source type: 8 bits per channel (standard for images)
    image, // the HTMLImageElement itself
  );

  // How to sample when the texture is scaled down or up
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

  // How to handle coordinates outside 0–1 range
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  return texture;
}

/**
 * Uploads the parsed LUT data to the GPU as a 3D texture.
 *
 * @param {WebGL2RenderingContext} gl
 * @param {Float32Array} data — the parsed LUT data from parseCubeFile()
 * @param {number} size — LUT size per axis (e.g. 32)
 * @returns {WebGLTexture}
 */
function loadLUTTexture(gl, data, size) {
  // Enable float textures (required for Float32Array data)
  gl.getExtension("OES_texture_float_linear");

  const texture = gl.createTexture();

  gl.bindTexture(gl.TEXTURE_3D, texture);

  gl.texImage3D(
    gl.TEXTURE_3D,
    0, // mipmap level
    gl.RGB32F, // internal format: 3 channels, 32-bit float each
    size, // width:  32
    size, // height: 32
    size, // depth:  32 → this is what makes it 3D
    0, // border (always 0)
    gl.RGB, // source format: 3 channels
    gl.FLOAT, // source type: 32-bit floats
    data, // the Float32Array from the parser
  );

  // LINEAR here means trilinear interpolation between LUT entries
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

  // Clamp on all 3 axes (S, T, and now R for the third dimension)
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE);

  return texture;
}

/**
 * Draws a full-screen rectangle applying the LUT to the image.
 *
 * @param {WebGL2RenderingContext} gl
 * @param {WebGLProgram} program
 * @param {WebGLTexture} imageTexture
 * @param {WebGLTexture} lutTexture
 */
function draw(gl, program, imageTexture, lutTexture) {
  gl.useProgram(program);

  // -------------------------------------------------
  // a. Vertex data: position + texture coordinates
  // -------------------------------------------------
  // Each row: [posX, posY, texX, texY]
  // Position: clip space (-1 to +1)
  // TexCoord: image space (0 to 1)
  const vertices = new Float32Array([
    -1, -1, 0, 1, 1, -1, 1, 1, -1, 1, 0, 0, 1, 1, 1, 0,
  ]);

  // Create a buffer on the GPU and upload the vertex data
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);

  // Tell the GPU how to read a_position from the buffer
  const posLocation = gl.getAttribLocation(program, "a_position");
  gl.enableVertexAttribArray(posLocation);
  gl.vertexAttribPointer(
    posLocation,
    2, // 2 floats per vertex (x, y)
    gl.FLOAT,
    false, // don't normalize
    16, // stride: 16 bytes between each vertex (4 floats × 4 bytes)
    0, // offset: start at byte 0
  );

  // Tell the GPU how to read a_texCoord from the same buffer
  const texLocation = gl.getAttribLocation(program, "a_texCoord");
  gl.enableVertexAttribArray(texLocation);
  gl.vertexAttribPointer(
    texLocation,
    2, // 2 floats per vertex (s, t)
    gl.FLOAT,
    false,
    16, // same stride
    8, // offset: starts at byte 8 (after the 2 position floats)
  );

  // -------------------------------------------------
  // b. Connect textures to the shader uniforms
  // -------------------------------------------------

  // Texture unit 0 → the image
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, imageTexture);
  gl.uniform1i(gl.getUniformLocation(program, "u_image"), 0);

  // Texture unit 1 → the LUT
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_3D, lutTexture);
  gl.uniform1i(gl.getUniformLocation(program, "u_lut"), 1);

  // -------------------------------------------------
  // c. Draw
  // -------------------------------------------------
  gl.viewport(0, 0, gl.canvas.width, gl.canvas.height);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
}
