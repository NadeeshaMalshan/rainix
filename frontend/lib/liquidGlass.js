// Live WebGL + SVG Liquid Glass Engine (Zero frozen background snapshots)
// Combines real-time native backdrop-filter + SVG feDisplacementMap edge refraction
// with a dynamic WebGL SDF curved-bezel, chromatic rim, and pointer-tracked specular shader.

const GLASS_SELECTOR = '.deep-frosted-pill, .deep-frosted-card, .glass-pane, [data-liquid-glass]';

function ensureSvgRefractionFilter() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('liquid-glass-svg-defs')) return;

  const svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('id', 'liquid-glass-svg-defs');
  svg.setAttribute('width', '0');
  svg.setAttribute('height', '0');
  svg.style.position = 'fixed';
  svg.style.pointerEvents = 'none';
  svg.style.opacity = '0';

  svg.innerHTML = `
    <defs>
      <filter id="liquid-glass-refract" x="-10%" y="-10%" width="120%" height="120%" color-interpolation-filters="sRGB">
        <feTurbulence type="fractalNoise" baseFrequency="0.012 0.012" numOctaves="2" seed="7" result="noise" />
        <feGaussianBlur in="noise" stdDeviation="2.5" result="smoothNoise" />
        <feDisplacementMap in="SourceGraphic" in2="smoothNoise" scale="22" xChannelSelector="R" yChannelSelector="G" />
      </filter>
    </defs>
  `;

  document.body.appendChild(svg);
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
  uniform vec2 u_resolution;
  uniform float u_borderRadius;
  uniform vec2 u_containerPosition;
  uniform vec2 u_mouse;
  uniform float u_time;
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

    // Dynamic pointer-tracked + ambient light direction
    vec2 pixelViewport = u_containerPosition + (coord - 0.5) * containerSize;
    vec2 toLight = u_mouse - pixelViewport;
    float lightDist = length(toLight);
    vec2 lightDir = lightDist > 1.0 ? normalize(toLight) : vec2(0.4, -0.8);

    vec2 ambientDir = normalize(vec2(cos(u_time * 0.45), sin(u_time * 0.35) - 0.5));
    vec2 combinedLight = normalize(mix(ambientDir, lightDir, 0.82));

    // Curved 3D liquid glass bezel bands
    float outerRim = exp(-distFromEdgeShape * 0.95);
    float bevelBand = exp(-distFromEdgeShape * 0.16);
    float innerCaustic = exp(-pow((distFromEdgeShape - 7.0) / 5.5, 2.0));

    vec3 surfaceNormal3D = normalize(vec3(shapeNormal * bevelBand * 2.1, 1.0));
    vec3 lightVec3D = normalize(vec3(combinedLight, 0.5));
    float spec = pow(max(dot(surfaceNormal3D, lightVec3D), 0.0), 8.0);
    float sharpSpec = pow(max(dot(surfaceNormal3D, lightVec3D), 0.0), 24.0);

    // Dynamic liquid ripple & diagonal caustic reflection
    float pointerGlow = exp(-lightDist / max(minDim * 1.15, 160.0));
    float causticWave = pow(max(0.0, sin((coord.x * 3.5 + coord.y * 2.5) - u_time * 0.7)), 3.0);

    // Chromatic dispersion tint on the curved glass bevel
    vec3 prismColor = mix(
      vec3(0.72, 0.88, 1.0),
      vec3(1.0, 0.94, 0.98),
      0.5 + 0.5 * dot(shapeNormal, combinedLight)
    );

    float rimStrength =
      (sharpSpec * outerRim * 0.72) +
      (spec * bevelBand * 0.32) +
      (innerCaustic * (0.14 + 0.22 * pointerGlow)) +
      (outerRim * (0.14 + 0.26 * pointerGlow));

    float surfaceSheen = (pointerGlow * 0.09) + (causticWave * bevelBand * 0.08);

    float maskDistance;
    if (isPill(u_resolution, u_borderRadius)) {
      maskDistance = pillDistance(coord, u_resolution, u_borderRadius);
    } else if (isCircle(u_resolution, u_borderRadius)) {
      maskDistance = circleDistance(coord, u_resolution, u_borderRadius);
    } else {
      maskDistance = roundedRectDistance(coord, u_resolution, u_borderRadius);
    }
    float mask = 1.0 - smoothstep(-1.0, 1.0, maskDistance);

    float totalAlpha = clamp(rimStrength + surfaceSheen, 0.0, 0.78) * mask;
    gl_FragColor = vec4(prismColor, totalAlpha);
  }
`;

export class LiquidGlassContainer {
  static instances = new Map();
  static mouse = { x: 0, y: 0, targetX: 0, targetY: 0 };
  static startTime = typeof performance !== 'undefined' ? performance.now() : 0;

  constructor(element, options = {}) {
    this.element = element;
    this.width = 0;
    this.height = 0;
    this.borderRadius = options.borderRadius ?? 24;
    this.canvas = null;
    this.refractEdge = null;
    this.gl = null;
    this.glRefs = null;
    this.webglInitialized = false;
    this.destroyed = false;
    this.resizeObserver = null;

    LiquidGlassContainer.instances.set(element, this);
    this.init();
  }

  init() {
    ensureSvgRefractionFilter();

    const computed = window.getComputedStyle(this.element);
    if (computed.position === 'static') {
      this.element.style.position = 'relative';
    }
    this.element.classList.add('liquid-glass-active');

    // Live SVG displacement bezel (refracts real-time moving background pixels at the edge)
    this.refractEdge = document.createElement('div');
    this.refractEdge.className = 'liquid-glass-refract-edge';
    this.element.insertBefore(this.refractEdge, this.element.firstChild);

    this.canvas = document.createElement('canvas');
    this.canvas.className = 'liquid-glass-canvas';
    this.canvas.style.position = 'absolute';
    this.canvas.style.inset = '0';
    this.canvas.style.width = '100%';
    this.canvas.style.height = '100%';
    this.canvas.style.pointerEvents = 'none';
    this.canvas.style.zIndex = '1';
    this.canvas.style.borderRadius = 'inherit';

    this.element.appendChild(this.canvas);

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
    const borderRadiusLoc = gl.getUniformLocation(program, 'u_borderRadius');
    const containerPositionLoc = gl.getUniformLocation(program, 'u_containerPosition');
    const mouseLoc = gl.getUniformLocation(program, 'u_mouse');
    const timeLoc = gl.getUniformLocation(program, 'u_time');

    this.glRefs = {
      gl,
      program,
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
    gl.uniform1f(borderRadiusLoc, this.borderRadius);

    this.webglInitialized = true;
    this.element.classList.add('liquid-glass-ready');
    this.render();
  }

  render(now = performance.now()) {
    if (this.destroyed || !this.webglInitialized || !this.glRefs?.gl || !this.canvas) return;
    const gl = this.glRefs.gl;
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;

    if (rect.bottom < -50 || rect.top > window.innerHeight + 50) return;

    const elapsed = (now - LiquidGlassContainer.startTime) * 0.001;

    gl.clear(gl.COLOR_BUFFER_BIT);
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
    if (this.refractEdge && this.refractEdge.parentNode) {
      this.refractEdge.parentNode.removeChild(this.refractEdge);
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

    LiquidGlassContainer.instances.forEach((inst) => inst.render(now));
  };

  animLoopId = requestAnimationFrame(tick);
}

export function refreshLiquidGlassSnapshot() {
  if (typeof window === 'undefined') return;
  attachAllGlassElements();
}

export function initLiquidGlassObserver() {
  if (typeof window === 'undefined') return () => {};

  ensureSvgRefractionFilter();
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
