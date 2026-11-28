// ---------- Get elements ----------
const canvas = document.getElementById("canvas");
const ctx = canvas.getContext("2d");

const drawBtn = document.getElementById("drawBtn");
const eraseBtn = document.getElementById("eraseBtn");
const fillBtn = document.getElementById("fillBtn");
const stampBtn = document.getElementById("stampBtn");
const undoBtn = document.getElementById("undoBtn");
const cleanBtn = document.getElementById("cleanBtn");

const sizeInput = document.getElementById("sizeInput");
const colorInput = document.getElementById("colorInput");
const brushSelect = document.getElementById("brushSelect");
const stabInput = document.getElementById("stabInput");
const colorHistoryBox = document.getElementById("colorHistory");

// ---------- App state ----------
let tool = "draw";      // "draw", "erase", "fill" or "stamp"
let isDrawing = false;  // true while the mouse button is held down
let lastPoint = null;   // last point of the line (after smoothing)
let undoStack = [];     // saved copies of the canvas (for undo)
let usedColors = [];    // the colors we used recently

const MAX_UNDO = 30;       // so we don't use too much memory
const MAX_COLORS = 8;      // how many colors we remember
const FILL_TOLERANCE = 40; // how similar colors must be for the fill

// ---------- Canvas setup ----------
function clearCanvas() {
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
}

clearCanvas();
ctx.lineJoin = "round";

// ---------- Helper functions ----------

// Mouse position on the canvas.
// The canvas can be shown smaller than its real size, so we scale the numbers.
function getPosition(event) {
  const rect = canvas.getBoundingClientRect();
  const scaleX = canvas.width / rect.width;
  const scaleY = canvas.height / rect.height;
  return {
    x: (event.clientX - rect.left) * scaleX,
    y: (event.clientY - rect.top) * scaleY,
  };
}

// Save the current canvas so we can undo later
function saveState() {
  undoStack.push(ctx.getImageData(0, 0, canvas.width, canvas.height));
  if (undoStack.length > MAX_UNDO) {
    undoStack.shift(); // remove the oldest one
  }
}

// Change the active tool and highlight its button
function setTool(newTool) {
  tool = newTool;
  drawBtn.classList.toggle("active", tool === "draw");
  eraseBtn.classList.toggle("active", tool === "erase");
  fillBtn.classList.toggle("active", tool === "fill");
  stampBtn.classList.toggle("active", tool === "stamp");
}

function undo() {
  if (undoStack.length === 0) return; // nothing to undo
  const lastState = undoStack.pop();
  ctx.putImageData(lastState, 0, 0);
}

function cleanCanvas() {
  saveState(); // so "clean" can also be undone
  clearCanvas();
}

// ---------- Color history ----------
function addToColorHistory(color) {
  // remove the color if it is already in the list, then put it first
  usedColors = usedColors.filter(function (c) {
    return c !== color;
  });
  usedColors.unshift(color);
  if (usedColors.length > MAX_COLORS) {
    usedColors.pop();
  }
  showColorHistory();
}

function showColorHistory() {
  colorHistoryBox.textContent = "";
  usedColors.forEach(function (color) {
    const swatch = document.createElement("button");
    swatch.className = "swatch";
    swatch.style.backgroundColor = color;
    swatch.title = color;
    swatch.addEventListener("click", function () {
      colorInput.value = color;
    });
    colorHistoryBox.appendChild(swatch);
  });
}

// ---------- Brushes ----------

// Draws one straight piece of line from one point to another
function strokeLine(from, to, color, width, cap) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = cap;
  ctx.beginPath();
  ctx.moveTo(from.x, from.y);
  ctx.lineTo(to.x, to.y);
  ctx.stroke();
}

// Spray: many small random dots around the line
function sprayLine(from, to, color, size) {
  ctx.fillStyle = color;
  const distance = Math.hypot(to.x - from.x, to.y - from.y);
  const steps = Math.max(1, Math.floor(distance / 4));

  for (let i = 1; i <= steps; i++) {
    const x = from.x + ((to.x - from.x) * i) / steps;
    const y = from.y + ((to.y - from.y) * i) / steps;

    for (let j = 0; j < size; j++) {
      const angle = Math.random() * Math.PI * 2;
      const radius = Math.random() * size;
      ctx.fillRect(x + Math.cos(angle) * radius, y + Math.sin(angle) * radius, 1.5, 1.5);
    }
  }
}

// Chooses how to draw, depending on the tool and the brush
function drawSegment(from, to) {
  const size = Number(sizeInput.value);
  const color = colorInput.value;

  if (tool === "erase") {
    strokeLine(from, to, "white", size, "round");
    return;
  }

  const brush = brushSelect.value;
  if (brush === "square") {
    strokeLine(from, to, color, size, "square");
  } else if (brush === "spray") {
    sprayLine(from, to, color, size);
  } else if (brush === "soft") {
    ctx.shadowBlur = size; // blurred edges
    ctx.shadowColor = color;
    strokeLine(from, to, color, size * 0.7, "round");
    ctx.shadowBlur = 0;
  } else {
    strokeLine(from, to, color, size, "round");
  }
}

// ---------- Fill ----------
function hexToRgb(hex) {
  return [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16),
  ];
}

// Is the pixel at position i close to the target color?
function isSimilar(data, i, target) {
  return (
    Math.abs(data[i] - target[0]) <= FILL_TOLERANCE &&
    Math.abs(data[i + 1] - target[1]) <= FILL_TOLERANCE &&
    Math.abs(data[i + 2] - target[2]) <= FILL_TOLERANCE
  );
}

// Paints the whole area with the same color, starting from the click point
function floodFill(startX, startY, hexColor) {
  const width = canvas.width;
  const height = canvas.height;
  const image = ctx.getImageData(0, 0, width, height);
  const data = image.data;

  const x0 = Math.floor(startX);
  const y0 = Math.floor(startY);
  const startIndex = (y0 * width + x0) * 4;
  const target = [data[startIndex], data[startIndex + 1], data[startIndex + 2]];
  const fill = hexToRgb(hexColor);

  const visited = new Uint8Array(width * height); // pixels we already checked
  const stack = [y0 * width + x0];
  visited[y0 * width + x0] = 1;

  function addPixel(p) {
    if (visited[p] === 0) {
      visited[p] = 1;
      stack.push(p);
    }
  }

  while (stack.length > 0) {
    const p = stack.pop();
    const i = p * 4;
    if (!isSimilar(data, i, target)) continue;

    data[i] = fill[0];
    data[i + 1] = fill[1];
    data[i + 2] = fill[2];
    data[i + 3] = 255;

    // check the 4 neighbours: left, right, up, down
    const x = p % width;
    if (x > 0) addPixel(p - 1);
    if (x < width - 1) addPixel(p + 1);
    if (p >= width) addPixel(p - width);
    if (p < width * (height - 1)) addPixel(p + width);
  }

  ctx.putImageData(image, 0, 0);
}

// ---------- Stamp ----------
// Draws a simple 5-point star around the point (x, y)
function drawStar(x, y, size) {
  const spikes = 5;
  const outerRadius = size;
  const innerRadius = size / 2.5;
  let angle = -Math.PI / 2; // start at the top
  const step = Math.PI / spikes;

  ctx.beginPath();
  for (let i = 0; i < spikes * 2; i++) {
    const radius = i % 2 === 0 ? outerRadius : innerRadius;
    ctx.lineTo(x + Math.cos(angle) * radius, y + Math.sin(angle) * radius);
    angle += step;
  }
  ctx.closePath();
  ctx.fillStyle = colorInput.value;
  ctx.fill();
}

// ---------- Mouse events ----------
function startAction(event) {
  const pos = getPosition(event);
  saveState(); // save before the change, so undo can go back

  if (tool === "fill") {
    floodFill(pos.x, pos.y, colorInput.value);
    addToColorHistory(colorInput.value);
    return;
  }

  if (tool === "stamp") {
    // stamp is placed once per click, no dragging
    drawStar(pos.x, pos.y, Number(sizeInput.value) * 2 + 10);
    addToColorHistory(colorInput.value);
    return;
  }

  // draw or erase
  isDrawing = true;
  lastPoint = pos;
  drawSegment(pos, pos); // a click without moving makes a dot
  if (tool === "draw") {
    addToColorHistory(colorInput.value);
  }
}

function moveAction(event) {
  if (!isDrawing) return;
  const pos = getPosition(event);

  // Stabilizer: the line does not jump to the mouse at once,
  // it moves only a part of the way. Higher level = smoother line.
  const level = Number(stabInput.value);
  const follow = 1 - level / 11; // 1 means "no smoothing"
  const next = {
    x: lastPoint.x + (pos.x - lastPoint.x) * follow,
    y: lastPoint.y + (pos.y - lastPoint.y) * follow,
  };

  drawSegment(lastPoint, next);
  lastPoint = next;
}

function stopAction() {
  isDrawing = false;
}

// Pointer events work for mouse, touch and pen
canvas.addEventListener("pointerdown", startAction);
canvas.addEventListener("pointermove", moveAction);
window.addEventListener("pointerup", stopAction);
canvas.addEventListener("pointerleave", stopAction);

// ---------- Button events ----------
drawBtn.addEventListener("click", function () {
  setTool("draw");
});

eraseBtn.addEventListener("click", function () {
  setTool("erase");
});

fillBtn.addEventListener("click", function () {
  setTool("fill");
});

stampBtn.addEventListener("click", function () {
  setTool("stamp");
});

undoBtn.addEventListener("click", undo);
cleanBtn.addEventListener("click", cleanCanvas);

// ---------- Hotkeys ----------
// We use event.code (the physical key), so it works
// with any keyboard layout, for example Ukrainian too.
function changeSize(amount) {
  const newSize = Number(sizeInput.value) + amount;
  const min = Number(sizeInput.min);
  const max = Number(sizeInput.max);
  sizeInput.value = Math.min(max, Math.max(min, newSize));
}

function chooseBrush(index) {
  brushSelect.selectedIndex = index;
  setTool("draw");
}

document.addEventListener("keydown", function (event) {
  // Ctrl+Z (or Cmd+Z on Mac) = undo
  if (event.ctrlKey || event.metaKey) {
    if (event.code === "KeyZ") {
      event.preventDefault();
      undo();
    }
    return;
  }

  switch (event.code) {
    case "KeyD": setTool("draw"); break;
    case "KeyE": setTool("erase"); break;
    case "KeyF": setTool("fill"); break;
    case "KeyS": setTool("stamp"); break;
    case "KeyC": cleanCanvas(); break;
    case "BracketLeft": changeSize(-3); break;
    case "BracketRight": changeSize(3); break;
    case "Digit1": chooseBrush(0); break;
    case "Digit2": chooseBrush(1); break;
    case "Digit3": chooseBrush(2); break;
    case "Digit4": chooseBrush(3); break;
  }
});