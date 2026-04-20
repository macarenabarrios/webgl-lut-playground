// main.js
//
// Connects the DOM (inputs, button) with the parser and renderer.

const state = {
  image: null, // HTMLImageElement
  cubeText: null, // Raw .cube file content
};

// DOM references
const imageInput = document.getElementById("imageInput");
const cubeInput = document.getElementById("cubeInput");
const applyBtn = document.getElementById("applyBtn");
const originalCanvas = document.getElementById("originalCanvas");
const resultCanvas = document.getElementById("resultCanvas");
const statusEl = document.getElementById("status");

// Image loading
imageInput.addEventListener("change", (e) => {
  const file = e.target.files[0];
  if (!file) return;

  const img = new Image();
  const reader = new FileReader();

  reader.onload = (event) => {
    img.onload = () => {
      state.image = img;

      originalCanvas.width = img.width;
      originalCanvas.height = img.height;

      const ctx = originalCanvas.getContext("2d");
      ctx.drawImage(img, 0, 0);

      updateStatus();
    };
    img.src = event.target.result;
  };

  reader.readAsDataURL(file);
});

// .cube file loading
cubeInput.addEventListener("change", (e) => {
  const file = e.target.files[0];
  if (!file) return;

  const reader = new FileReader();

  reader.onload = (event) => {
    state.cubeText = event.target.result;
    updateStatus();
  };

  reader.readAsText(file);
});

function updateStatus() {
  const hasImage = state.image !== null;
  const hasCube = state.cubeText !== null;

  applyBtn.disabled = !(hasImage && hasCube);

  if (hasImage && hasCube) {
    statusEl.textContent =
      "Image: " +
      state.image.width +
      "×" +
      state.image.height +
      " — .cube loaded (" +
      state.cubeText.split("\n").length +
      " lines). Ready.";
  } else if (hasImage) {
    statusEl.textContent =
      "Image: " +
      state.image.width +
      "×" +
      state.image.height +
      " — Missing .cube file.";
  } else if (hasCube) {
    statusEl.textContent = ".cube loaded — Missing image.";
  }
}

// Apply LUT
applyBtn.addEventListener("click", () => {
  try {
    // 1. Parse the .cube file
    const lut = parseCubeFile(state.cubeText);

    // 2. Set the result canvas to the same size as the image
    resultCanvas.width = state.image.width;
    resultCanvas.height = state.image.height;

    // 3. Create WebGL2 context on the result canvas
    const gl = createGLContext(resultCanvas);

    // 4. Compile shaders and link program
    const program = createLUTProgram(gl);

    // 5. Upload image and LUT to the GPU
    const imageTexture = loadTexture(gl, state.image);
    const lutTexture = loadLUTTexture(gl, lut.data, lut.size);

    // 6. Draw
    draw(gl, program, imageTexture, lutTexture);

    statusEl.textContent = "LUT applied — size: " + lut.size + "³";
  } catch (err) {
    statusEl.textContent = "Error: " + err.message;
    console.error(err);
  }
});
