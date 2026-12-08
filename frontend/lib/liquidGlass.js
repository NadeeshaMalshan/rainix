// Dynamic WebGL Liquid Glass engine adapted from dashersw/liquid-glass-js
// https://github.com/dashersw/liquid-glass-js
// Enhanced with real-time pointer specular reflection, Fresnel rim lighting,
// chromatic dispersion, scroll reactivity, and periodic background re-sampling.

const GLASS_SELECTOR = '.deep-frosted-pill, .deep-frosted-card, .glass-pane, [data-liquid-glass]';

let html2canvasPromise = null;

function loadHtml2Canvas() {
  if (typeof window === 'undefined') return Promise.reject(new Error('SSR'));
  if (window.html2canvas) return Promise.resolve(window.html2canvas);
  if (html2canvasPromise) return html2canvasPromise;

  html2canvasPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/dist/html2canvas.min.js';
    script.async = true;
    script.onload = () => {
      if (window.html2canvas) resolve(window.html2canvas);
      else reject(new Error('html2canvas failed to load'));
    };
    script.onerror = (err) => reject(err);
    document.head.appendChild(script);
  });

  return html2canvasPromise;
}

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
  uniform vec2 u_textureSize;
  uniform float u_scrollY;
  uniform float u_blurRadius;
  uniform float u_borderRadius;
  uniform vec2 u_containerPosition;
  uniform vec2 u_mouse;
  uniform float u_time;
  uniform float u_warp;
  uniform float u_edgeIntensity;
  uniform float u_rimIntensity;
  uniform float u_baseIntensity;
  uniform float u_edgeDistance;
  uniform float u_rimDistance;
  uniform float u_baseDistance;
  uniform float u_cornerBoost;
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
    vec2 textureSize = max(u_textureSize, vec2(1.0));

    vec2 containerCenter = u_containerPosition + vec2(0.0, u_scrollY);
    vec2 containerOffset = (coord - 0.5) * containerSize;
    vec2 pagePixel = containerCenter + containerOffset;
    vec2 textureCoord = pagePixel / textureSize;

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
      vec2 dir = coord - vec2(0.5, 0.5);
      shapeNormal = length(dir) > 0.0 ? normalize(dir) : vec2(0.0, 1.0);
    }
    distFromEdgeShape = max(distFromEdgeShape, 0.0);

    float distFromLeft = coord.x;
    float distFromRight = 1.0 - coord.x;
    float distFromTop = coord.y;
    float distFromBottom = 1.0 - coord.y;
    float minDim = max(min(u_resolution.x, u_resolution.y), 1.0);
    float distFromEdge = distFromEdgeShape / minDim;

    float normalizedDistance = distFromEdge * minDim;
    float baseIntensity = 1.0 - exp(-normalizedDistance * u_baseDistance);
    float edgeIntensity = exp(-normalizedDistance * u_edgeDistance);
    float rimIntensity = exp(-normalizedDistance * u_rimDistance);

    float baseComponent = u_warp > 0.5 ? baseIntensity * u_baseIntensity : 0.0;
    float totalIntensity = baseComponent + edgeIntensity * u_edgeIntensity + rimIntensity * u_rimIntensity;

    vec2 baseRefraction = shapeNormal * totalIntensity;

    float cornerProximityX = min(distFromLeft, distFromRight);
    float cornerProximityY = min(distFromTop, distFromBottom);
    float cornerDistance = max(cornerProximityX, cornerProximityY);
    float cornerNormalized = cornerDistance * minDim;

    float cornerBoost = exp(-cornerNormalized * 0.3) * u_cornerBoost;
    vec2 cornerRefraction = shapeNormal * cornerBoost;

    vec2 perpendicular = vec2(-shapeNormal.y, shapeNormal.x);
    float ripplePhase = distFromEdge * 25.0 - u_time * 1.1;
    float rippleEffect = sin(ripplePhase) * u_rippleEffect * rimIntensity;
    vec2 textureRefraction = perpendicular * rippleEffect;

    vec2 totalRefraction = baseRefraction + cornerRefraction + textureRefraction;
    vec2 refractedCoord = textureCoord + totalRefraction;

    // Chromatic dispersion along the curved glass rim
    vec2 dispersionOffset = shapeNormal * (edgeIntensity * 0.0045 + rimIntensity * 0.002);

    vec4 color = vec4(0.0);
    vec2 texelSize = 1.0 / textureSize;
    float sigma = max(u_blurRadius / 2.0, 0.5);
    vec2 blurStep = texelSize * sigma;
    float totalWeight = 0.0;

    for (float i = -5.0; i <= 5.0; i += 1.0) {
      for (float j = -5.0; j <= 5.0; j += 1.0) {
        float distance = length(vec2(i, j));
        if (distance > 5.0) continue;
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

    // Subtle glass vertical tint
    float gradientPosition = coord.y;
    vec3 topTint = vec3(1.0, 1.0, 1.0);
    vec3 bottomTint = vec3(0.7, 0.75, 0.85);
    vec3 gradientTint = mix(topTint, bottomTint, gradientPosition);
    color = vec4(mix(color.rgb, gradientTint, u_tintOpacity), color.a);

    // Dynamic pointer-tracked & time-animated Fresnel specular reflection
    vec2 pixelViewport = u_containerPosition + (coord - 0.5) * containerSize;
    vec2 toLight = u_mouse - pixelViewport;
    float lightDist = length(toLight);
    vec2 lightDir = lightDist > 1.0 ? normalize(toLight) : vec2(0.4, -0.8);

    // Ambient rotating highlight blended with pointer light
    vec2 ambientDir = normalize(vec2(cos(u_time * 0.35), sin(u_time * 0.25) - 0.5));
    vec2 combinedLight = normalize(mix(ambientDir, lightDir, 0.72));

    // Curved 3D-like rim normal
    float rimCurve = exp(-normalizedDistance * 0.16);
    vec3 surfaceNormal3D = normalize(vec3(shapeNormal * rimCurve * 1.4, 1.0));
    vec3 lightVec3D = normalize(vec3(combinedLight, 0.65));
    float spec = pow(max(dot(surfaceNormal3D, lightVec3D), 0.0), 14.0);

    // Broad soft pointer sheen across the glass surface
    float pointerProximity = exp(-lightDist / max(minDim * 1.6, 180.0));
    float fresnelRim = exp(-normalizedDistance * 0.35);
    float dynamicHighlight = (spec * fresnelRim * 0.55) + (pointerProximity * 0.12) + (fresnelRim * 0.14);

    // Subtle top-left-to-bottom-right glass reflection band
    float sheenBand = smoothstep(0.35, 0.0, abs((coord.x * 0.7 + coord.y * 0.5) - (0.55 + 0.18 * sin(u_time * 0.4))));
    dynamicHighlight += sheenBand * 0.045;

    color.rgb += vec3(0.92, 0.96, 1.0) * dynamicHighlight;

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

export class LiquidGlassContainer {
  static instances = new Map();
  static pageSnapshot = null;
  static snapshotImage = null;
  static isCapturing = false;
  static waiting = [];
  static mouse = { x: 0, y: 0, targetX: 0, targetY: 0 };
  static startTime = typeof performance !== 'undefined' ? performance.now() : 0;

  constructor(element, options = {}) {
    this.element = element;
    this.width = 0;
    this.height = 0;
    this.borderRadius = options.borderRadius ?? 24;
    this.tintOpacity = options.tintOpacity ?? 0.12;
    this.warp = options.warp ?? true;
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
      preserveDrawingBuffer: true,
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

    if (LiquidGlassContainer.snapshotImage) {
      this.setupShader(LiquidGlassContainer.snapshotImage);
    } else if (LiquidGlassContainer.isCapturing) {
      LiquidGlassContainer.waiting.push(this);
    } else {
      LiquidGlassContainer.waiting.push(this);
      LiquidGlassContainer.captureSnapshot();
    }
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

  static async captureSnapshot() {
    if (typeof window === 'undefined' || LiquidGlassContainer.isCapturing) return;
    LiquidGlassContainer.isCapturing = true;

    try {
      const html2canvas = await loadHtml2Canvas();
      const snapshot = await html2canvas(document.body, {
        scale: 1,
        useCORS: true,
        allowTaint: true,
        backgroundColor: null,
        logging: false,
        ignoreElements: (el) => {
          if (!el || !el.classList) return false;
          return (
            el.classList.contains('liquid-glass-canvas') ||
            el.classList.contains('liquid-glass-active') ||
            el.classList.contains('deep-frosted-pill') ||
            el.classList.contains('deep-frosted-card') ||
            el.classList.contains('deep-frosted-dropdown') ||
            el.classList.contains('glass-pane')
          );
        },
      });

      LiquidGlassContainer.pageSnapshot = snapshot;
      const img = new Image();
      img.onload = () => {
        LiquidGlassContainer.snapshotImage = img;
        LiquidGlassContainer.isCapturing = false;

        const queue = LiquidGlassContainer.waiting.splice(0);
        queue.forEach((inst) => {
          if (!inst.destroyed && !inst.webglInitialized) {
            inst.setupShader(img);
          }
        });

        LiquidGlassContainer.instances.forEach((inst) => {
          if (!inst.destroyed && inst.webglInitialized) {
            inst.updateTexture(img);
          }
        });
      };
      img.onerror = () => {
        LiquidGlassContainer.isCapturing = false;
        LiquidGlassContainer.waiting = [];
      };
      img.src = snapshot.toDataURL();
    } catch {
      LiquidGlassContainer.isCapturing = false;
      LiquidGlassContainer.waiting = [];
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

  setupShader(image) {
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
    const textureSizeLoc = gl.getUniformLocation(program, 'u_textureSize');
    const scrollYLoc = gl.getUniformLocation(program, 'u_scrollY');
    const blurRadiusLoc = gl.getUniformLocation(program, 'u_blurRadius');
    const borderRadiusLoc = gl.getUniformLocation(program, 'u_borderRadius');
    const containerPositionLoc = gl.getUniformLocation(program, 'u_containerPosition');
    const mouseLoc = gl.getUniformLocation(program, 'u_mouse');
    const timeLoc = gl.getUniformLocation(program, 'u_time');
    const warpLoc = gl.getUniformLocation(program, 'u_warp');
    const edgeIntensityLoc = gl.getUniformLocation(program, 'u_edgeIntensity');
    const rimIntensityLoc = gl.getUniformLocation(program, 'u_rimIntensity');
    const baseIntensityLoc = gl.getUniformLocation(program, 'u_baseIntensity');
    const edgeDistanceLoc = gl.getUniformLocation(program, 'u_edgeDistance');
    const rimDistanceLoc = gl.getUniformLocation(program, 'u_rimDistance');
    const baseDistanceLoc = gl.getUniformLocation(program, 'u_baseDistance');
    const cornerBoostLoc = gl.getUniformLocation(program, 'u_cornerBoost');
    const rippleEffectLoc = gl.getUniformLocation(program, 'u_rippleEffect');
    const tintOpacityLoc = gl.getUniformLocation(program, 'u_tintOpacity');
    const imageLoc = gl.getUniformLocation(program, 'u_image');

    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    this.glRefs = {
      gl,
      program,
      texture,
      textureSizeLoc,
      scrollYLoc,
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
    gl.uniform2f(textureSizeLoc, image.width, image.height);
    gl.uniform1f(blurRadiusLoc, 5.5);
    gl.uniform1f(borderRadiusLoc, this.borderRadius);
    gl.uniform1f(warpLoc, this.warp ? 1.0 : 0.0);
    gl.uniform1f(edgeIntensityLoc, 0.016);
    gl.uniform1f(rimIntensityLoc, 0.075);
    gl.uniform1f(baseIntensityLoc, 0.012);
    gl.uniform1f(edgeDistanceLoc, 0.15);
    gl.uniform1f(rimDistanceLoc, 0.8);
    gl.uniform1f(baseDistanceLoc, 0.1);
    gl.uniform1f(cornerBoostLoc, 0.025);
    gl.uniform1f(rippleEffectLoc, 0.12);
    gl.uniform1f(tintOpacityLoc, this.tintOpacity);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.uniform1i(imageLoc, 0);

    this.webglInitialized = true;
    this.element.classList.add('liquid-glass-ready');
    this.render();
  }

  updateTexture(image) {
    if (this.destroyed || !this.glRefs?.gl) return;
    const gl = this.glRefs.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.glRefs.texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
    gl.uniform2f(this.glRefs.textureSizeLoc, image.width, image.height);
    this.render();
  }

  render(now = performance.now()) {
    if (this.destroyed || !this.webglInitialized || !this.glRefs?.gl || !this.canvas) return;
    const gl = this.glRefs.gl;
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;

    // Skip off-screen cards to keep 60fps smooth
    if (rect.bottom < -50 || rect.top > window.innerHeight + 50) return;

    const scrollY = window.pageYOffset || document.documentElement.scrollTop || 0;
    const elapsed = (now - LiquidGlassContainer.startTime) * 0.001;

    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform1f(this.glRefs.scrollYLoc, scrollY);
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
let snapshotIntervalId = null;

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

    // Smoothly interpolate pointer coordinates for fluid specular reflection
    const m = LiquidGlassContainer.mouse;
    m.x += (m.targetX - m.x) * 0.14;
    m.y += (m.targetY - m.y) * 0.14;

    LiquidGlassContainer.instances.forEach((inst) => inst.render(now));
  };

  animLoopId = requestAnimationFrame(tick);
}

export function refreshLiquidGlassSnapshot() {
  if (typeof window === 'undefined') return;
  LiquidGlassContainer.snapshotImage = null;
  LiquidGlassContainer.pageSnapshot = null;
  LiquidGlassContainer.captureSnapshot();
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
        refreshLiquidGlassSnapshot();
      },
      { passive: true }
    );

    // Periodically refresh background snapshot so moving clouds/animations reflect dynamically
    snapshotIntervalId = window.setInterval(() => {
      if (!document.hidden && LiquidGlassContainer.instances.size > 0) {
        LiquidGlassContainer.captureSnapshot();
      }
    }, 3500);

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
