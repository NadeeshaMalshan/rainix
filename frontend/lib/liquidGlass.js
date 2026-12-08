// Real-Time WebGL Liquid Glass Engine (adapted from dashersw/liquid-glass-js)
// Samples the live animated sky, sun/moon, and clouds directly into a 0.5x offscreen canvas
// every frame—zero html2canvas, zero frozen background renders, real-time optical refraction.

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

    // Map card pixel to normalized live viewport background texture [0..1]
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

    // Optical edge & rim refraction (like dashersw/liquid-glass-js)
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

    // Gaussian blur + chromatic dispersion
    vec4 color = vec4(0.0);
    vec2 texelSize = 1.0 / viewportSize;
    float sigma = max(u_blurRadius / 2.0, 0.5);
    vec2 blurStep = texelSize * sigma * 2.0;
    float totalWeight = 0.0;

    for (float i = -4.0; i <= 4.0; i += 1.0) {
      for (float j = -4.0; j <= 4.0; j += 1.0) {
        float distance = length(vec2(i, j));
        if (distance > 4.0) continue;
        float weight = exp(-(distance * distance) / (2.0 * sigma * sigma));
        vec2 offset = vec2(i, j) * blurStep;
        float r = texture2D(u_image, clamp(refractedCoord + dispersionOffset + offset, 0.0, 1.0)).r;
        float g = texture2D(u_image, clamp(refractedCoord + offset, 0.0, 1.0)).g;
        float b = texture2D(u_image, clamp(refractedCoord - dispersionOffset + offset, 0.0, 1.0)).b;
        color += vec4(r, g, b, 1.0) * weight;
        totalWeight += weight;
      }
    }

    color /= max(totalWeight, 0.0001);

    // Subtle dark-slate glass tint for crisp white text legibility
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

// Shared live background compositor (0.5x viewport scale, zero frozen snapshots)
let liveBgCanvas = null;
let liveBgCtx = null;

function parseLinearGradientColors(bgImage) {
  if (!bgImage || !bgImage.includes('gradient')) return null;
  const matches = bgImage.match(/rgba?\([^)]+\)|#[0-9a-fA-F]{3,8}/g);
  return matches && matches.length >= 2 ? matches : null;
}

function updateLiveBackgroundCanvas() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return null;

  const scale = 0.5;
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

  // 1. Sample live page background gradient
  const rootBgEl = document.querySelector('main > div') || document.body;
  const rootStyle = window.getComputedStyle(rootBgEl);
  const gradColors = parseLinearGradientColors(rootStyle.backgroundImage);

  if (gradColors) {
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    gradColors.forEach((col, idx) => {
      grad.addColorStop(idx / (gradColors.length - 1), col);
    });
    ctx.fillStyle = grad;
  } else {
    ctx.fillStyle = rootStyle.backgroundColor && rootStyle.backgroundColor !== 'rgba(0, 0, 0, 0)'
      ? rootStyle.backgroundColor
      : '#0f172a';
  }
  ctx.fillRect(0, 0, w, h);

  // 2. Draw live sun/moon celestial image if visible
  const celestialImgs = document.querySelectorAll('img[alt="Sun"], img[alt="Moon"]');
  celestialImgs.forEach((img) => {
    if (!img.complete || img.naturalWidth === 0) return;
    const style = window.getComputedStyle(img.parentElement || img);
    if (style.display === 'none' || style.visibility === 'hidden') return;
    const rect = img.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    ctx.save();
    ctx.globalAlpha = parseFloat(style.opacity || '1');
    ctx.drawImage(img, rect.left * scale, rect.top * scale, rect.width * scale, rect.height * scale);
    ctx.restore();
  });

  // 3. Draw live moving clouds at their exact current animation positions
  const clouds = document.querySelectorAll('img.weather-cloud');
  clouds.forEach((cloud) => {
    if (!cloud.complete || cloud.naturalWidth === 0) return;
    const rect = cloud.getBoundingClientRect();
    if (rect.right < 0 || rect.left > window.innerWidth || rect.bottom < 0 || rect.top > window.innerHeight) {
      return;
    }
    const style = window.getComputedStyle(cloud);
    const opacity = parseFloat(style.opacity || '0.7');
    if (opacity <= 0.01) return;
    ctx.save();
    ctx.globalAlpha = opacity;
    if (style.filter && style.filter !== 'none') {
      ctx.filter = style.filter;
    }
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
    this.borderRadius = options.borderRadius ?? 24;
    this.tintOpacity = options.tintOpacity ?? 0.22;
    this.canvas = null;
    this.gl = null;
    this.glRefs = null;
    this.webglInitialized = false;
    this.destroyed = false;
    this.resizeObserver = null;

    LiquidGlassContainer.instances.set(element, this);
    this.init();
  }

  init() {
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

    this.gl = this.canvas.getContext('webgl', {
      preserveDrawingBuffer: false,
      alpha: true,
      premultipliedAlpha: false,
    });

    if (!this.gl) return;

    this.updateSizeFromDOM();

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => {
        if (!this.destroyed) {
          this.updateSizeFromDOM();
          this.render();
        }
      });
      this.resizeObserver.observe(this.element);
    }

    this.setupShader();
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
      this.canvas.width = newWidth;
      this.canvas.height = newHeight;
    }

    if (this.glRefs?.gl) {
      const gl = this.glRefs.gl;
      gl.viewport(0, 0, this.width, this.height);
      gl.uniform2f(this.glRefs.resolutionLoc, this.width, this.height);
      gl.uniform1f(this.glRefs.borderRadiusLoc, this.borderRadius);
    }
  }

  compileShader(gl, type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      gl.deleteShader(shader);
      return null;
    }
    return shader;
  }

  createProgram(gl) {
    const vs = this.compileShader(gl, gl.VERTEX_SHADER, VS_SOURCE);
    const fs = this.compileShader(gl, gl.FRAGMENT_SHADER, FS_SOURCE);
    if (!vs || !fs) return null;

    const program = gl.createProgram();
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      gl.deleteProgram(program);
      return null;
    }
    return program;
  }

  setupShader() {
    if (this.destroyed || !this.gl) return;
    const gl = this.gl;
    const program = this.createProgram(gl);
    if (!program) return;

    gl.useProgram(program);

    const positionBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, positionBuffer);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
      gl.STATIC_DRAW
    );

    const texcoordBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, texcoordBuffer);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([0, 1, 1, 1, 0, 0, 0, 0, 1, 1, 1, 0]),
      gl.STATIC_DRAW
    );

    const positionLoc = gl.getAttribLocation(program, 'a_position');
    const texcoordLoc = gl.getAttribLocation(program, 'a_texcoord');
    const resolutionLoc = gl.getUniformLocation(program, 'u_resolution');
    const viewportSizeLoc = gl.getUniformLocation(program, 'u_viewportSize');
    const blurRadiusLoc = gl.getUniformLocation(program, 'u_blurRadius');
    const borderRadiusLoc = gl.getUniformLocation(program, 'u_borderRadius');
    const containerPositionLoc = gl.getUniformLocation(program, 'u_containerPosition');
    const mouseLoc = gl.getUniformLocation(program, 'u_mouse');
    const timeLoc = gl.getUniformLocation(program, 'u_time');
    const edgeIntensityLoc = gl.getUniformLocation(program, 'u_edgeIntensity');
    const rimIntensityLoc = gl.getUniformLocation(program, 'u_rimIntensity');
    const edgeDistanceLoc = gl.getUniformLocation(program, 'u_edgeDistance');
    const rimDistanceLoc = gl.getUniformLocation(program, 'u_rimDistance');
    const rippleEffectLoc = gl.getUniformLocation(program, 'u_rippleEffect');
    const tintOpacityLoc = gl.getUniformLocation(program, 'u_tintOpacity');
    const imageLoc = gl.getUniformLocation(program, 'u_image');

    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    this.glRefs = {
      gl,
      program,
      texture,
      viewportSizeLoc,
      resolutionLoc,
      borderRadiusLoc,
      containerPositionLoc,
      mouseLoc,
      timeLoc,
    };

    gl.bindBuffer(gl.ARRAY_BUFFER, positionBuffer);
    gl.enableVertexAttribArray(positionLoc);
    gl.vertexAttribPointer(positionLoc, 2, gl.FLOAT, false, 0, 0);

    gl.bindBuffer(gl.ARRAY_BUFFER, texcoordBuffer);
    gl.enableVertexAttribArray(texcoordLoc);
    gl.vertexAttribPointer(texcoordLoc, 2, gl.FLOAT, false, 0, 0);

    gl.viewport(0, 0, this.width, this.height);
    gl.clearColor(0, 0, 0, 0);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

    gl.uniform2f(resolutionLoc, this.width, this.height);
    gl.uniform2f(viewportSizeLoc, window.innerWidth, window.innerHeight);
    gl.uniform1f(blurRadiusLoc, 4.5);
    gl.uniform1f(borderRadiusLoc, this.borderRadius);
    gl.uniform1f(edgeIntensityLoc, 0.022);
    gl.uniform1f(rimIntensityLoc, 0.065);
    gl.uniform1f(edgeDistanceLoc, 0.14);
    gl.uniform1f(rimDistanceLoc, 0.75);
    gl.uniform1f(rippleEffectLoc, 0.09);
    gl.uniform1f(tintOpacityLoc, this.tintOpacity);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.uniform1i(imageLoc, 0);

    this.webglInitialized = true;
    this.element.classList.add('liquid-glass-ready');
    this.render();
  }

  render(now = performance.now(), bgCanvas = null) {
    if (this.destroyed || !this.webglInitialized || !this.glRefs?.gl || !this.canvas) return;
    const gl = this.glRefs.gl;
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;

    if (rect.bottom < -50 || rect.top > window.innerHeight + 50) return;

    const sourceCanvas = bgCanvas || updateLiveBackgroundCanvas();
    if (sourceCanvas) {
      gl.bindTexture(gl.TEXTURE_2D, this.glRefs.texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sourceCanvas);
    }

    const elapsed = (now - LiquidGlassContainer.startTime) * 0.001;

    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform2f(this.glRefs.viewportSizeLoc, window.innerWidth, window.innerHeight);
    gl.uniform1f(this.glRefs.timeLoc, elapsed);
    gl.uniform2f(
      this.glRefs.mouseLoc,
      LiquidGlassContainer.mouse.x,
      LiquidGlassContainer.mouse.y
    );
    gl.uniform2f(
      this.glRefs.containerPositionLoc,
      rect.left + rect.width / 2,
      rect.top + rect.height / 2
    );
    gl.drawArrays(gl.TRIANGLES, 0, 6);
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

function attachAllGlassElements() {
  if (typeof document === 'undefined') return;
  document.querySelectorAll(GLASS_SELECTOR).forEach((el) => {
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

    const m = LiquidGlassContainer.mouse;
    m.x += (m.targetX - m.x) * 0.14;
    m.y += (m.targetY - m.y) * 0.14;

    const bgCanvas = updateLiveBackgroundCanvas();
    LiquidGlassContainer.instances.forEach((inst) => inst.render(now, bgCanvas));
  };

  animLoopId = requestAnimationFrame(tick);
}

export function refreshLiquidGlassSnapshot() {
  if (typeof window === 'undefined') return;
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
