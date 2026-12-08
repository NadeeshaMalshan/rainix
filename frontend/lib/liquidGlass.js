// High-Performance Real-Time WebGL Liquid Glass Engine (adapted from dashersw/liquid-glass-js)
// Uses ONE fixed-size shared offscreen WebGL canvas (no per-frame framebuffer reallocation),
// 0.5x glass render scale + fast 9-tap blur, and cached background gradient sampling.

const GLASS_SELECTOR = '.deep-frosted-pill, .deep-frosted-card, .glass-pane, [data-liquid-glass]';

const VS_SOURCE = `
  attribute vec2 a_position;
  attribute vec2 a_texcoord;
  varying vec2 v_texcoord;

  void main() {
    gl_Position = vec4(a_position, 0.0, 1.0);
    v_texcoord = a_texcoord;
  }
`;

const FS_SOURCE = `
  precision mediump float;
  uniform sampler2D u_image;
  uniform vec2 u_resolution;
  uniform vec2 u_viewportSize;
  uniform vec2 u_glCanvasSize;
  uniform float u_blurRadius;
  uniform float u_borderRadius;
  uniform vec2 u_containerPosition;
  uniform vec2 u_mouse;
  uniform float u_time;
  uniform float u_edgeIntensity;
  uniform float u_rimIntensity;
  uniform float u_edgeDistance;
  uniform float u_rimDistance;
  uniform float u_rippleEffect;
  uniform float u_tintOpacity;
  varying vec2 v_texcoord;

  float roundedRectDistance(vec2 coord, vec2 size, float radius) {
    vec2 center = size * 0.5;
    vec2 pixelCoord = coord * size;
    vec2 toCorner = abs(pixelCoord - center) - (center - radius);
    float outsideCorner = length(max(toCorner, 0.0));
    float insideCorner = min(max(toCorner.x, toCorner.y), 0.0);
    return (outsideCorner + insideCorner - radius);
  }

  float circleDistance(vec2 coord, vec2 size, float radius) {
    vec2 center = vec2(0.5, 0.5);
    vec2 pixelCoord = coord * size;
    vec2 centerPixel = center * size;
    return length(pixelCoord - centerPixel) - radius;
  }

  bool isPill(vec2 size, float radius) {
    float heightRatioDiff = abs(radius - size.y * 0.5);
    bool radiusMatchesHeight = heightRatioDiff < 2.0;
    bool isWiderThanTall = size.x > size.y + 4.0;
    return radiusMatchesHeight && isWiderThanTall;
  }

  bool isCircle(vec2 size, float radius) {
    float minDim = min(size.x, size.y);
    bool radiusMatchesMinDim = abs(radius - minDim * 0.5) < 1.5;
    bool isRoughlySquare = abs(size.x - size.y) < 4.0;
    return radiusMatchesMinDim && isRoughlySquare;
  }

  float pillDistance(vec2 coord, vec2 size, float radius) {
    vec2 center = size * 0.5;
    vec2 pixelCoord = coord * size;
    vec2 capsuleStart = vec2(radius, center.y);
    vec2 capsuleEnd = vec2(size.x - radius, center.y);
    vec2 capsuleAxis = capsuleEnd - capsuleStart;
    float capsuleLength = length(capsuleAxis);

    if (capsuleLength > 0.0) {
      vec2 toPoint = pixelCoord - capsuleStart;
      float t = clamp(dot(toPoint, capsuleAxis) / dot(capsuleAxis, capsuleAxis), 0.0, 1.0);
      vec2 closestPointOnAxis = capsuleStart + t * capsuleAxis;
      return length(pixelCoord - closestPointOnAxis) - radius;
    }
    return length(pixelCoord - center) - radius;
  }

  void main() {
    vec2 coord = v_texcoord;
    vec2 containerSize = u_resolution;
    vec2 viewportSize = max(u_viewportSize, vec2(1.0));

    vec2 containerOffset = (coord - 0.5) * containerSize;
    vec2 viewportPixel = u_containerPosition + containerOffset;
    vec2 textureCoord = viewportPixel / viewportSize;

    float distFromEdgeShape;
    vec2 shapeNormal;

    if (isPill(u_resolution, u_borderRadius)) {
      distFromEdgeShape = -pillDistance(coord, u_resolution, u_borderRadius);
      vec2 center = vec2(0.5, 0.5);
      vec2 pixelCoord = coord * u_resolution;
      vec2 capsuleStart = vec2(u_borderRadius, center.y * u_resolution.y);
      vec2 capsuleEnd = vec2(u_resolution.x - u_borderRadius, center.y * u_resolution.y);
      vec2 capsuleAxis = capsuleEnd - capsuleStart;
      float capsuleLength = length(capsuleAxis);

      if (capsuleLength > 0.0) {
        vec2 toPoint = pixelCoord - capsuleStart;
        float t = clamp(dot(toPoint, capsuleAxis) / dot(capsuleAxis, capsuleAxis), 0.0, 1.0);
        vec2 closestPointOnAxis = capsuleStart + t * capsuleAxis;
        vec2 normalDir = pixelCoord - closestPointOnAxis;
        shapeNormal = length(normalDir) > 0.0 ? normalize(normalDir) : vec2(0.0, 1.0);
      } else {
        shapeNormal = normalize(coord - center);
      }
    } else if (isCircle(u_resolution, u_borderRadius)) {
      distFromEdgeShape = -circleDistance(coord, u_resolution, u_borderRadius);
      shapeNormal = normalize(coord - vec2(0.5, 0.5));
    } else {
      distFromEdgeShape = -roundedRectDistance(coord, u_resolution, u_borderRadius);
      vec2 pixelCoord = coord * u_resolution;
      vec2 halfSize = u_resolution * 0.5;
      vec2 d = pixelCoord - halfSize;
      vec2 edgeDist = halfSize - abs(d);
      if (edgeDist.x < edgeDist.y) {
        shapeNormal = vec2(sign(d.x), 0.0);
      } else {
        shapeNormal = vec2(0.0, sign(d.y));
      }
    }
    distFromEdgeShape = max(distFromEdgeShape, 0.0);

    float minDim = max(min(u_resolution.x, u_resolution.y), 1.0);
    float distFromEdge = distFromEdgeShape / minDim;

    float edgeIntensity = exp(-distFromEdgeShape * u_edgeDistance);
    float rimIntensity = exp(-distFromEdgeShape * u_rimDistance);
    float totalIntensity = edgeIntensity * u_edgeIntensity + rimIntensity * u_rimIntensity;

    vec2 baseRefraction = shapeNormal * totalIntensity;
    vec2 perpendicular = vec2(-shapeNormal.y, shapeNormal.x);
    float ripplePhase = distFromEdge * 22.0 - u_time * 0.9;
    float rippleEffect = sin(ripplePhase) * u_rippleEffect * rimIntensity;
    vec2 textureRefraction = perpendicular * rippleEffect;

    vec2 refractedCoord = textureCoord + baseRefraction + textureRefraction;
    vec2 dispersionOffset = shapeNormal * (edgeIntensity * 0.0045 + rimIntensity * 0.002);

    // Fast 9-tap Gaussian blur + chromatic dispersion (9x faster than 81-tap)
    vec2 texelSize = 1.0 / viewportSize;
    vec2 blurStep = texelSize * u_blurRadius * 2.2;
    vec4 color = vec4(0.0);
    float totalWeight = 0.0;

    for (float i = -1.0; i <= 1.0; i += 1.0) {
      for (float j = -1.0; j <= 1.0; j += 1.0) {
        float w = (i == 0.0 && j == 0.0) ? 0.25 : ((i == 0.0 || j == 0.0) ? 0.125 : 0.0625);
        vec2 offset = vec2(i, j) * blurStep;
        float r = texture2D(u_image, clamp(refractedCoord + dispersionOffset + offset, 0.0, 1.0)).r;
        float g = texture2D(u_image, clamp(refractedCoord + offset, 0.0, 1.0)).g;
        float b = texture2D(u_image, clamp(refractedCoord - dispersionOffset + offset, 0.0, 1.0)).b;
        color += vec4(r, g, b, 1.0) * w;
        totalWeight += w;
      }
    }
    color /= totalWeight;

    vec3 darkGlassTint = mix(vec3(0.08, 0.12, 0.20), vec3(0.04, 0.07, 0.13), coord.y);
    color.rgb = mix(color.rgb, darkGlassTint, u_tintOpacity);

    // Dynamic pointer-tracked + ambient Fresnel specular reflection on curved rim
    vec2 toLight = u_mouse - viewportPixel;
    float lightDist = length(toLight);
    vec2 lightDir = lightDist > 1.0 ? normalize(toLight) : vec2(0.4, -0.8);

    vec2 ambientDir = normalize(vec2(cos(u_time * 0.45), sin(u_time * 0.32) - 0.45));
    vec2 combinedLight = normalize(mix(ambientDir, lightDir, 0.8));

    float rimBevel = exp(-distFromEdgeShape * 0.18);
    float crispEdge = exp(-distFromEdgeShape * 0.9);
    vec3 surfaceNormal3D = normalize(vec3(shapeNormal * rimBevel * 1.85, 1.0));
    vec3 lightVec3D = normalize(vec3(combinedLight, 0.52));
    float spec = pow(max(dot(surfaceNormal3D, lightVec3D), 0.0), 10.0);

    float pointerProximity = exp(-lightDist / max(minDim * 1.2, 160.0));
    float rimGlow = (spec * rimBevel * 0.42) + (crispEdge * pointerProximity * 0.18) + (crispEdge * 0.06);

    color.rgb += vec3(0.88, 0.94, 1.0) * rimGlow;

    float maskDistance;
    if (isPill(u_resolution, u_borderRadius)) {
      maskDistance = pillDistance(coord, u_resolution, u_borderRadius);
    } else if (isCircle(u_resolution, u_borderRadius)) {
      maskDistance = circleDistance(coord, u_resolution, u_borderRadius);
    } else {
      maskDistance = roundedRectDistance(coord, u_resolution, u_borderRadius);
    }
    float mask = 1.0 - smoothstep(-1.0, 1.0, maskDistance);

    gl_FragColor = vec4(color.rgb, mask);
  }
`;

// Shared live background compositor (0.25x viewport scale for ultra-fast CPU/GPU transfer)
let liveBgCanvas = null;
let liveBgCtx = null;
let cachedGradColors = null;
let lastGradCheck = 0;

// Fixed-size shared WebGL renderer (never reallocates framebuffer per card)
let sharedGL = null;

function getSharedWebGL() {
  if (typeof document === 'undefined') return null;
  if (sharedGL) return sharedGL;

  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 512;

  const gl = canvas.getContext('webgl', {
    preserveDrawingBuffer: true,
    alpha: true,
    premultipliedAlpha: false,
  });
  if (!gl) return null;

  const compile = (type, src) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      gl.deleteShader(s);
      return null;
    }
    return s;
  };

  const vs = compile(gl.VERTEX_SHADER, VS_SOURCE);
  const fs = compile(gl.FRAGMENT_SHADER, FS_SOURCE);
  if (!vs || !fs) return null;

  const program = gl.createProgram();
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;

  gl.useProgram(program);

  const positionBuffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, positionBuffer);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
    gl.STATIC_DRAW
  );
  const positionLoc = gl.getAttribLocation(program, 'a_position');
  gl.enableVertexAttribArray(positionLoc);
  gl.vertexAttribPointer(positionLoc, 2, gl.FLOAT, false, 0, 0);

  const texcoordBuffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, texcoordBuffer);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([0, 1, 1, 1, 0, 0, 0, 0, 1, 1, 1, 0]),
    gl.STATIC_DRAW
  );
  const texcoordLoc = gl.getAttribLocation(program, 'a_texcoord');
  gl.enableVertexAttribArray(texcoordLoc);
  gl.vertexAttribPointer(texcoordLoc, 2, gl.FLOAT, false, 0, 0);

  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  gl.clearColor(0, 0, 0, 0);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

  gl.uniform1f(gl.getUniformLocation(program, 'u_blurRadius'), 4.5);
  gl.uniform1f(gl.getUniformLocation(program, 'u_edgeIntensity'), 0.022);
  gl.uniform1f(gl.getUniformLocation(program, 'u_rimIntensity'), 0.065);
  gl.uniform1f(gl.getUniformLocation(program, 'u_edgeDistance'), 0.14);
  gl.uniform1f(gl.getUniformLocation(program, 'u_rimDistance'), 0.75);
  gl.uniform1f(gl.getUniformLocation(program, 'u_rippleEffect'), 0.09);

  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.uniform1i(gl.getUniformLocation(program, 'u_image'), 0);

  sharedGL = {
    canvas,
    gl,
    texture,
    resolutionLoc: gl.getUniformLocation(program, 'u_resolution'),
    viewportSizeLoc: gl.getUniformLocation(program, 'u_viewportSize'),
    borderRadiusLoc: gl.getUniformLocation(program, 'u_borderRadius'),
    containerPositionLoc: gl.getUniformLocation(program, 'u_containerPosition'),
    mouseLoc: gl.getUniformLocation(program, 'u_mouse'),
    timeLoc: gl.getUniformLocation(program, 'u_time'),
    tintOpacityLoc: gl.getUniformLocation(program, 'u_tintOpacity'),
  };

  return sharedGL;
}

function parseLinearGradientColors(bgImage) {
  if (!bgImage || !bgImage.includes('gradient')) return null;
  const matches = bgImage.match(/rgba?\([^)]+\)|#[0-9a-fA-F]{3,8}/g);
  return matches && matches.length >= 2 ? matches : null;
}

function updateLiveBackgroundCanvas(now) {
  if (typeof window === 'undefined' || typeof document === 'undefined') return null;

  const scale = 0.25;
  const w = Math.max(1, Math.ceil(window.innerWidth * scale));
  const h = Math.max(1, Math.ceil(window.innerHeight * scale));

  if (!liveBgCanvas) {
    liveBgCanvas = document.createElement('canvas');
    liveBgCtx = liveBgCanvas.getContext('2d', { alpha: false });
  }
  if (liveBgCanvas.width !== w || liveBgCanvas.height !== h) {
    liveBgCanvas.width = w;
    liveBgCanvas.height = h;
  }

  const ctx = liveBgCtx;
  if (!ctx) return null;

  if (!cachedGradColors || now - lastGradCheck > 500) {
    lastGradCheck = now;
    const rootBgEl = document.querySelector('main > div') || document.body;
    const rootStyle = window.getComputedStyle(rootBgEl);
    cachedGradColors = parseLinearGradientColors(rootStyle.backgroundImage);
  }

  if (cachedGradColors) {
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    cachedGradColors.forEach((col, idx) => {
      grad.addColorStop(idx / (cachedGradColors.length - 1), col);
    });
    ctx.fillStyle = grad;
  } else {
    ctx.fillStyle = '#0f172a';
  }
  ctx.fillRect(0, 0, w, h);

  const celestialImgs = document.querySelectorAll('img[alt="Sun"], img[alt="Moon"]');
  celestialImgs.forEach((img) => {
    if (!img.complete || img.naturalWidth === 0) return;
    const parent = img.parentElement;
    if (parent && parent.classList.contains('hidden')) return;
    const rect = img.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    ctx.drawImage(img, rect.left * scale, rect.top * scale, rect.width * scale, rect.height * scale);
  });

  const clouds = document.querySelectorAll('img.weather-cloud');
  clouds.forEach((cloud) => {
    if (!cloud.complete || cloud.naturalWidth === 0) return;
    const rect = cloud.getBoundingClientRect();
    if (rect.right < 0 || rect.left > window.innerWidth || rect.bottom < 0 || rect.top > window.innerHeight) {
      return;
    }
    ctx.save();
    ctx.globalAlpha = 0.65;
    ctx.drawImage(cloud, rect.left * scale, rect.top * scale, rect.width * scale, rect.height * scale);
    ctx.restore();
  });

  return liveBgCanvas;
}

export class LiquidGlassContainer {
  static instances = new Map();
  static mouse = { x: 0, y: 0, targetX: 0, targetY: 0 };
  static startTime = typeof performance !== 'undefined' ? performance.now() : 0;

  constructor(element, options = {}) {
    this.element = element;
    this.width = 0;
    this.height = 0;
    this.renderW = 0;
    this.renderH = 0;
    this.borderRadius = options.borderRadius ?? 24;
    this.tintOpacity = options.tintOpacity ?? 0.24;
    this.canvas = null;
    this.ctx2d = null;
    this.initialized = false;
    this.destroyed = false;
    this.resizeObserver = null;

    LiquidGlassContainer.instances.set(element, this);
    this.init();
  }

  init() {
    const renderer = getSharedWebGL();
    if (!renderer) return;

    const computed = window.getComputedStyle(this.element);
    if (computed.position === 'static') {
      this.element.style.position = 'relative';
    }
    this.element.classList.add('liquid-glass-active');

    this.canvas = document.createElement('canvas');
    this.canvas.className = 'liquid-glass-canvas';
    this.canvas.style.position = 'absolute';
    this.canvas.style.inset = '0';
    this.canvas.style.width = '100%';
    this.canvas.style.height = '100%';
    this.canvas.style.pointerEvents = 'none';
    this.canvas.style.zIndex = '-1';
    this.canvas.style.borderRadius = 'inherit';

    this.element.insertBefore(this.canvas, this.element.firstChild);
    this.ctx2d = this.canvas.getContext('2d');

    this.updateSizeFromDOM();

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => {
        if (!this.destroyed) {
          this.updateSizeFromDOM();
        }
      });
      this.resizeObserver.observe(this.element);
    }

    this.initialized = true;
    this.element.classList.add('liquid-glass-ready');
  }

  updateSizeFromDOM() {
    if (this.destroyed || !this.element || !this.canvas) return;
    const rect = this.element.getBoundingClientRect();
    const newWidth = Math.max(1, Math.ceil(rect.width));
    const newHeight = Math.max(1, Math.ceil(rect.height));

    const computed = window.getComputedStyle(this.element);
    const parsedRadius = parseFloat(computed.borderTopLeftRadius);
    if (!Number.isNaN(parsedRadius)) {
      this.borderRadius = Math.min(parsedRadius, Math.min(newWidth, newHeight) / 2);
    }

    if (newWidth !== this.width || newHeight !== this.height) {
      this.width = newWidth;
      this.height = newHeight;
      // Render at 0.5x resolution into each card's 2D canvas (4x fewer shader pixels)
      this.renderW = Math.max(1, Math.ceil(newWidth * 0.5));
      this.renderH = Math.max(1, Math.ceil(newHeight * 0.5));
      this.canvas.width = this.renderW;
      this.canvas.height = this.renderH;
    }
  }

  render(now, renderer, rect) {
    if (this.destroyed || !this.initialized || !this.ctx2d || !this.canvas) return;
    if (rect.width === 0 || rect.height === 0) return;
    if (rect.bottom < -50 || rect.top > window.innerHeight + 50) return;

    const { gl, canvas: glCanvas } = renderer;
    const rw = Math.min(this.renderW, glCanvas.width);
    const rh = Math.min(this.renderH, glCanvas.height);

    const elapsed = (now - LiquidGlassContainer.startTime) * 0.001;

    gl.viewport(0, 0, rw, rh);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform2f(renderer.resolutionLoc, this.width, this.height);
    gl.uniform2f(renderer.viewportSizeLoc, window.innerWidth, window.innerHeight);
    gl.uniform1f(renderer.borderRadiusLoc, this.borderRadius);
    gl.uniform1f(renderer.tintOpacityLoc, this.tintOpacity);
    gl.uniform1f(renderer.timeLoc, elapsed);
    gl.uniform2f(renderer.mouseLoc, LiquidGlassContainer.mouse.x, LiquidGlassContainer.mouse.y);
    gl.uniform2f(
      renderer.containerPositionLoc,
      rect.left + rect.width / 2,
      rect.top + rect.height / 2
    );
    gl.drawArrays(gl.TRIANGLES, 0, 6);

    // Source in WebGL canvas is bottom-left origin (0, glCanvas.height - rh)
    const srcY = glCanvas.height - rh;
    this.ctx2d.clearRect(0, 0, this.renderW, this.renderH);
    this.ctx2d.drawImage(glCanvas, 0, srcY, rw, rh, 0, 0, this.renderW, this.renderH);
  }

  destroy() {
    this.destroyed = true;
    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }
    if (this.canvas && this.canvas.parentNode) {
      this.canvas.parentNode.removeChild(this.canvas);
    }
    if (this.element) {
      this.element.classList.remove('liquid-glass-active', 'liquid-glass-ready');
    }
    LiquidGlassContainer.instances.delete(this.element);
  }
}

let observerInitialized = false;
let mutationObserver = null;
let animLoopId = null;
let lastFrameTime = 0;

function attachAllGlassElements() {
  if (typeof document === 'undefined') return;
  document.querySelectorAll(GLASS_SELECTOR).forEach((el) => {
    if (el.hasAttribute('data-no-liquid-glass')) return;
    if (!LiquidGlassContainer.instances.has(el)) {
      new LiquidGlassContainer(el);
    }
  });
}

function startAnimationLoop() {
  if (animLoopId !== null) return;

  const tick = (now) => {
    animLoopId = requestAnimationFrame(tick);
    if (document.hidden || LiquidGlassContainer.instances.size === 0) return;

    // Smooth ~30fps cap to prevent main-thread saturation
    if (now - lastFrameTime < 32) return;
    lastFrameTime = now;

    const renderer = getSharedWebGL();
    if (!renderer) return;

    const m = LiquidGlassContainer.mouse;
    m.x += (m.targetX - m.x) * 0.2;
    m.y += (m.targetY - m.y) * 0.2;

    const bgCanvas = updateLiveBackgroundCanvas(now);
    if (bgCanvas) {
      const { gl, texture } = renderer;
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bgCanvas);
    }

    // Batch all DOM rect reads before canvas writes to avoid layout thrashing
    const rects = [];
    LiquidGlassContainer.instances.forEach((inst) => {
      if (!inst.destroyed && inst.canvas) {
        rects.push([inst, inst.canvas.getBoundingClientRect()]);
      }
    });

    for (let i = 0; i < rects.length; i++) {
      rects[i][0].render(now, renderer, rects[i][1]);
    }
  };

  animLoopId = requestAnimationFrame(tick);
}

export function refreshLiquidGlassSnapshot() {
  if (typeof window === 'undefined') return;
  cachedGradColors = null;
  attachAllGlassElements();
}

export function initLiquidGlassObserver() {
  if (typeof window === 'undefined') return () => {};

  attachAllGlassElements();

  if (!observerInitialized) {
    observerInitialized = true;

    LiquidGlassContainer.mouse.x = window.innerWidth * 0.35;
    LiquidGlassContainer.mouse.y = window.innerHeight * 0.25;
    LiquidGlassContainer.mouse.targetX = LiquidGlassContainer.mouse.x;
    LiquidGlassContainer.mouse.targetY = LiquidGlassContainer.mouse.y;

    window.addEventListener(
      'pointermove',
      (e) => {
        LiquidGlassContainer.mouse.targetX = e.clientX;
        LiquidGlassContainer.mouse.targetY = e.clientY;
      },
      { passive: true }
    );

    window.addEventListener(
      'resize',
      () => {
        LiquidGlassContainer.instances.forEach((inst) => inst.updateSizeFromDOM());
      },
      { passive: true }
    );

    mutationObserver = new MutationObserver((mutations) => {
      let added = false;
      for (const m of mutations) {
        if (m.removedNodes.length) {
          m.removedNodes.forEach((node) => {
            if (node.nodeType !== 1) return;
            if (LiquidGlassContainer.instances.has(node)) {
              LiquidGlassContainer.instances.get(node).destroy();
            }
            node.querySelectorAll?.(GLASS_SELECTOR).forEach((child) => {
              if (LiquidGlassContainer.instances.has(child)) {
                LiquidGlassContainer.instances.get(child).destroy();
              }
            });
          });
        }
        if (m.addedNodes.length) {
          added = true;
        }
      }
      if (added) {
        attachAllGlassElements();
      }
    });

    mutationObserver.observe(document.body, { childList: true, subtree: true });
    startAnimationLoop();
  }

  return () => {
    // Keep global observer & rAF loop alive across client route transitions
  };
}
