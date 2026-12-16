import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Img,
  continueRender,
  delayRender,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import { FillLayer } from '../../FillLayer';
import { useStudioStyle } from '../../style/StyleProvider';

export interface NormalPlateLight {
  /** Normalized X coordinate in `[0, 1]` (left → right; continuous float, never `Math.floor`) */
  x: number;
  /** Normalized Y coordinate in `[0, 1]` (top → bottom) */
  y: number;
  /** Virtual height above the 2D plate (default `0.18`, typical `0.08..0.45`) */
  z?: number;
  /** Light color as hex string (e.g. `'#F5C451'` warm gold or `'#38BDF8'` cyan) */
  color: string;
  /** Light intensity multiplier (`0..4`, `0` turns light off cleanly) */
  intensity: number;
  /** Attenuation radius in normalized canvas units (default `0.55`) */
  radius?: number;
}

export interface NormalLitPlateProps {
  /** Base 2K keyframe image (relative to `public/` or http(s)/data/blob/leading-slash URL) */
  albedoSrc: string;
  /** Pixel-locked camera-space 2K 3D surface normal map (`npx make-pictures assets maps --types=normals`) */
  normalMapSrc: string;
  /** Up to 6 dynamic 60 FPS colored point lights casting light onto the plate via its normal map */
  lights: ReadonlyArray<NormalPlateLight>;
  /** Normal map green-channel convention (`'opengl'` = +Y up [default, matches `assets maps`], `'directx'` = -Y up) */
  normalSpace?: 'opengl' | 'directx';
  /** Base ambient illumination preserving the original painted lighting (`0..1`, default `0.78`) */
  ambient?: number;
  /** Blinn-Phong specular glint strength (`0..1`, default `0.24`) */
  specularStrength?: number;
  /** Blinn-Phong specular exponent (default `26`) */
  shininess?: number;
  /** Guard frame 0 with a pure solid `bgColor` plate (default `false`) */
  cleanFirstFrame?: boolean;
  /** Backdrop color behind the plate */
  bgColor?: string;
  /** Optional 1:1 pixel-aligned 60 FPS overlays layered directly over the plate (`zoom = 1.0`) */
  children?: React.ReactNode;
}

const MAX_LIGHTS = 6;

const VERT_SRC = `#version 300 es
precision highp float;
in vec2 a_pos;
out vec2 v_uv;
void main() {
  v_uv = vec2(a_pos.x * 0.5 + 0.5, 0.5 - a_pos.y * 0.5);
  gl_Position = vec4(a_pos, 0.0, 1.0);
}`;

const FRAG_SRC = `#version 300 es
precision highp float;
in vec2 v_uv;
out vec4 outColor;

uniform sampler2D u_albedo;
uniform sampler2D u_normal;
uniform float u_aspect;
uniform float u_normalYSign;
uniform float u_ambient;
uniform float u_specStrength;
uniform float u_shininess;
uniform int u_lightCount;
uniform vec4 u_lightPosRad[${MAX_LIGHTS}];
uniform vec4 u_lightColInt[${MAX_LIGHTS}];

void main() {
  vec4 albedoSample = texture(u_albedo, v_uv);
  vec3 albedo = albedoSample.rgb;
  vec3 nRaw = texture(u_normal, v_uv).rgb * 2.0 - 1.0;
  vec3 N = normalize(vec3(nRaw.x, nRaw.y * u_normalYSign, max(0.05, nRaw.z)));
  vec3 V = vec3(0.0, 0.0, 1.0);

  vec3 lit = albedo * u_ambient;

  for (int i = 0; i < ${MAX_LIGHTS}; i++) {
    if (i >= u_lightCount) break;
    vec4 pr = u_lightPosRad[i];
    vec4 ci = u_lightColInt[i];
    if (ci.a <= 0.0001) continue;

    vec3 delta = vec3((pr.x - v_uv.x) * u_aspect, pr.y - v_uv.y, pr.z);
    float dist = length(delta);
    float radius = max(0.05, pr.w);
    float atten = 1.0 / (1.0 + (dist / radius) * (dist / radius) * 2.4);
    float smoothCutoff = clamp(1.0 - smoothstep(radius * 0.65, radius * 2.4, dist), 0.0, 1.0);
    float falloff = atten * smoothCutoff * ci.a;

    vec3 L = normalize(vec3(delta.x, -delta.y, delta.z));
    float diff = max(dot(N, L), 0.0);
    vec3 H = normalize(L + V);
    float spec = pow(max(dot(N, H), 0.0), u_shininess) * u_specStrength;

    lit += (albedo * diff + vec3(spec)) * ci.rgb * falloff;
  }

  // Soft filmic shoulder to prevent harsh RGB clipping under multi-light peaks
  vec3 mapped = lit / (vec3(1.0) + max(lit - vec3(0.88), vec3(0.0)) * 0.45);
  outColor = vec4(clamp(mapped, 0.0, 1.0), albedoSample.a);
}`;

function resolveMediaUrl(src: string): string {
  const trimmed = src.trim();
  if (
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('data:') ||
    trimmed.startsWith('blob:') ||
    trimmed.startsWith('/')
  ) {
    return trimmed;
  }
  return staticFile(trimmed);
}

/**
 * Parses a hex color (`#RGB` or `#RRGGBB`) into normalized `[r, g, b]` in `0..1`.
 */
export function parseHexColorToRgb01(hex: string): [number, number, number] {
  const clean = hex.trim().replace(/^#/, '');
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16) / 255;
    const g = parseInt(clean[1] + clean[1], 16) / 255;
    const b = parseInt(clean[2] + clean[2], 16) / 255;
    return [
      Number.isFinite(r) ? r : 1,
      Number.isFinite(g) ? g : 1,
      Number.isFinite(b) ? b : 1,
    ];
  }
  if (clean.length >= 6) {
    const r = parseInt(clean.slice(0, 2), 16) / 255;
    const g = parseInt(clean.slice(2, 4), 16) / 255;
    const b = parseInt(clean.slice(4, 6), 16) / 255;
    return [
      Number.isFinite(r) ? r : 1,
      Number.isFinite(g) ? g : 1,
      Number.isFinite(b) ? b : 1,
    ];
  }
  return [1, 1, 1];
}

function loadHtmlImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(err);
    img.src = url;
  });
}

function compileShader(
  gl: WebGL2RenderingContext,
  type: number,
  source: string
): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

interface WebGlRelightResources {
  gl: WebGL2RenderingContext;
  program: WebGLProgram;
  albedoTex: WebGLTexture;
  normalTex: WebGLTexture;
  vao: WebGLVertexArrayObject;
  vbo: WebGLBuffer;
  uniforms: {
    albedo: WebGLUniformLocation | null;
    normal: WebGLUniformLocation | null;
    aspect: WebGLUniformLocation | null;
    normalYSign: WebGLUniformLocation | null;
    ambient: WebGLUniformLocation | null;
    specStrength: WebGLUniformLocation | null;
    shininess: WebGLUniformLocation | null;
    lightCount: WebGLUniformLocation | null;
    lightPosRad: WebGLUniformLocation | null;
    lightColInt: WebGLUniformLocation | null;
  };
}

interface DrawParams {
  width: number;
  height: number;
  lights: ReadonlyArray<NormalPlateLight>;
  normalSpace: 'opengl' | 'directx';
  ambient: number;
  specularStrength: number;
  shininess: number;
}

function drawRelitQuad(res: WebGlRelightResources, params: DrawParams): void {
  const { gl, program, albedoTex, normalTex, vao, uniforms } = res;
  gl.viewport(0, 0, params.width, params.height);
  gl.useProgram(program);
  gl.bindVertexArray(vao);

  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, albedoTex);
  gl.uniform1i(uniforms.albedo, 0);

  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, normalTex);
  gl.uniform1i(uniforms.normal, 1);

  gl.uniform1f(uniforms.aspect, params.width / Math.max(1, params.height));
  gl.uniform1f(
    uniforms.normalYSign,
    params.normalSpace === 'directx' ? -1.0 : 1.0
  );
  gl.uniform1f(uniforms.ambient, params.ambient);
  gl.uniform1f(uniforms.specStrength, params.specularStrength);
  gl.uniform1f(uniforms.shininess, params.shininess);

  const activeLights = params.lights.slice(0, MAX_LIGHTS);
  gl.uniform1i(uniforms.lightCount, activeLights.length);

  const posRad = new Float32Array(MAX_LIGHTS * 4);
  const colInt = new Float32Array(MAX_LIGHTS * 4);
  for (let i = 0; i < activeLights.length; i++) {
    const l = activeLights[i];
    const [r, g, b] = parseHexColorToRgb01(l.color);
    posRad[i * 4 + 0] = l.x;
    posRad[i * 4 + 1] = l.y;
    posRad[i * 4 + 2] = l.z ?? 0.18;
    posRad[i * 4 + 3] = l.radius ?? 0.55;
    colInt[i * 4 + 0] = r;
    colInt[i * 4 + 1] = g;
    colInt[i * 4 + 2] = b;
    colInt[i * 4 + 3] = Math.max(0, l.intensity);
  }

  gl.uniform4fv(uniforms.lightPosRad, posRad);
  gl.uniform4fv(uniforms.lightColInt, colInt);

  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
}

function disposeResources(res: WebGlRelightResources): void {
  res.gl.deleteTexture(res.albedoTex);
  res.gl.deleteTexture(res.normalTex);
  res.gl.deleteBuffer(res.vbo);
  res.gl.deleteVertexArray(res.vao);
  res.gl.deleteProgram(res.program);
}

/**
 * Pure WebGL2 2K Normal-Map Relighting Plate (ZERO `three` dependency!).
 *
 * Uses hardware mipmaps (`LINEAR_MIPMAP_LINEAR`) + anisotropic filtering (`anisotropy = 8`),
 * keeps a locked `1.0×` coordinate space for `0.00 px` drift on overlaid 60 FPS graphics,
 * supports Clean Frame 0 without breaking WebGL initialization, and falls back gracefully
 * to a static `<Img>` when WebGL2 is unavailable.
 */
export const NormalLitPlate: React.FC<NormalLitPlateProps> = ({
  albedoSrc,
  normalMapSrc,
  lights,
  normalSpace = 'opengl',
  ambient = 0.78,
  specularStrength = 0.24,
  shininess = 26,
  cleanFirstFrame = false,
  bgColor,
  children,
}) => {
  const frame = useCurrentFrame();
  const { width, height } = useVideoConfig();
  const studioStyle = useStudioStyle();

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const resRef = useRef<WebGlRelightResources | null>(null);
  const drawParamsRef = useRef<DrawParams>({
    width,
    height,
    lights,
    normalSpace,
    ambient,
    specularStrength,
    shininess,
  });
  drawParamsRef.current = {
    width,
    height,
    lights,
    normalSpace,
    ambient,
    specularStrength,
    shininess,
  };

  const [fallback2d, setFallback2d] = useState(false);
  const [readyVersion, setReadyVersion] = useState(0);

  const resolvedBg = bgColor ?? studioStyle?.palette?.bgCanvas ?? '#070B14';
  const resolvedAlbedo = resolveMediaUrl(albedoSrc);
  const resolvedNormal = resolveMediaUrl(normalMapSrc);
  const hideForCleanFrame0 = cleanFirstFrame && frame <= 0;

  const paintNow = useCallback(() => {
    const res = resRef.current;
    if (!res) return;
    drawRelitQuad(res, drawParamsRef.current);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') {
      setFallback2d(true);
      return;
    }

    setFallback2d(false);
    const canvas = canvasRef.current;
    if (!canvas) return;

    const handle = delayRender('NormalLitPlate textures');
    let released = false;
    const releaseOnce = (): void => {
      if (released) return;
      released = true;
      continueRender(handle);
    };

    let cancelled = false;

    const init = async (): Promise<void> => {
      let gl: WebGL2RenderingContext | null = null;
      let vs: WebGLShader | null = null;
      let fs: WebGLShader | null = null;
      let program: WebGLProgram | null = null;
      let vao: WebGLVertexArrayObject | null = null;
      let vbo: WebGLBuffer | null = null;
      let albedoTex: WebGLTexture | null = null;
      let normalTex: WebGLTexture | null = null;

      const cleanupPartial = (): void => {
        if (!gl) return;
        if (albedoTex) gl.deleteTexture(albedoTex);
        if (normalTex) gl.deleteTexture(normalTex);
        if (vbo) gl.deleteBuffer(vbo);
        if (vao) gl.deleteVertexArray(vao);
        if (program) gl.deleteProgram(program);
        if (vs) gl.deleteShader(vs);
        if (fs) gl.deleteShader(fs);
      };

      try {
        gl = canvas.getContext('webgl2', {
          alpha: false,
          antialias: false,
          preserveDrawingBuffer: true,
        });
        if (!gl) {
          if (!cancelled) setFallback2d(true);
          releaseOnce();
          return;
        }

        const [albedoImg, normalImg] = await Promise.all([
          loadHtmlImage(resolvedAlbedo),
          loadHtmlImage(resolvedNormal),
        ]);
        if (cancelled) {
          releaseOnce();
          return;
        }

        vs = compileShader(gl, gl.VERTEX_SHADER, VERT_SRC);
        fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAG_SRC);
        if (!vs || !fs) {
          cleanupPartial();
          setFallback2d(true);
          releaseOnce();
          return;
        }

        program = gl.createProgram();
        if (!program) {
          cleanupPartial();
          setFallback2d(true);
          releaseOnce();
          return;
        }
        gl.attachShader(program, vs);
        gl.attachShader(program, fs);
        gl.linkProgram(program);
        gl.deleteShader(vs);
        gl.deleteShader(fs);
        vs = null;
        fs = null;

        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
          cleanupPartial();
          setFallback2d(true);
          releaseOnce();
          return;
        }

        vao = gl.createVertexArray();
        vbo = gl.createBuffer();
        if (!vao || !vbo) {
          cleanupPartial();
          setFallback2d(true);
          releaseOnce();
          return;
        }
        gl.bindVertexArray(vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
        gl.bufferData(
          gl.ARRAY_BUFFER,
          new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
          gl.STATIC_DRAW
        );
        const posLoc = gl.getAttribLocation(program, 'a_pos');
        gl.enableVertexAttribArray(posLoc);
        gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);

        const anisoExt =
          gl.getExtension('EXT_texture_filter_anisotropic') ||
          gl.getExtension('WEBKIT_EXT_texture_filter_anisotropic');
        const maxAniso = anisoExt
          ? Math.min(
              8,
              Number(
                gl.getParameter(anisoExt.MAX_TEXTURE_MAX_ANISOTROPY_EXT) || 1
              )
            )
          : 1;

        const uploadTex = (img: HTMLImageElement): WebGLTexture | null => {
          if (!gl) return null;
          const tex = gl.createTexture();
          if (!tex) return null;
          gl.bindTexture(gl.TEXTURE_2D, tex);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
          gl.texParameteri(
            gl.TEXTURE_2D,
            gl.TEXTURE_MIN_FILTER,
            gl.LINEAR_MIPMAP_LINEAR
          );
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
          gl.texImage2D(
            gl.TEXTURE_2D,
            0,
            gl.RGBA,
            gl.RGBA,
            gl.UNSIGNED_BYTE,
            img
          );
          gl.generateMipmap(gl.TEXTURE_2D);
          if (anisoExt && maxAniso > 1) {
            gl.texParameterf(
              gl.TEXTURE_2D,
              anisoExt.TEXTURE_MAX_ANISOTROPY_EXT,
              maxAniso
            );
          }
          return tex;
        };

        albedoTex = uploadTex(albedoImg);
        normalTex = uploadTex(normalImg);
        if (!albedoTex || !normalTex) {
          cleanupPartial();
          setFallback2d(true);
          releaseOnce();
          return;
        }

        const nextResources: WebGlRelightResources = {
          gl,
          program,
          albedoTex,
          normalTex,
          vao,
          vbo,
          uniforms: {
            albedo: gl.getUniformLocation(program, 'u_albedo'),
            normal: gl.getUniformLocation(program, 'u_normal'),
            aspect: gl.getUniformLocation(program, 'u_aspect'),
            normalYSign: gl.getUniformLocation(program, 'u_normalYSign'),
            ambient: gl.getUniformLocation(program, 'u_ambient'),
            specStrength: gl.getUniformLocation(program, 'u_specStrength'),
            shininess: gl.getUniformLocation(program, 'u_shininess'),
            lightCount: gl.getUniformLocation(program, 'u_lightCount'),
            lightPosRad: gl.getUniformLocation(program, 'u_lightPosRad'),
            lightColInt: gl.getUniformLocation(program, 'u_lightColInt'),
          },
        };

        if (resRef.current) {
          disposeResources(resRef.current);
        }
        resRef.current = nextResources;
        // Draw immediately before releasing delayRender so Frame 0 / stills are never blank
        drawRelitQuad(nextResources, drawParamsRef.current);
        setReadyVersion((v) => v + 1);
        releaseOnce();
      } catch {
        cleanupPartial();
        if (!cancelled) setFallback2d(true);
        releaseOnce();
      }
    };

    void init();

    return () => {
      cancelled = true;
      releaseOnce();
      const res = resRef.current;
      if (res) {
        disposeResources(res);
        resRef.current = null;
      }
    };
  }, [resolvedAlbedo, resolvedNormal]);

  useEffect(() => {
    if (fallback2d) return;
    paintNow();
  }, [
    frame,
    width,
    height,
    lights,
    normalSpace,
    ambient,
    specularStrength,
    shininess,
    fallback2d,
    readyVersion,
    paintNow,
  ]);

  return (
    <FillLayer style={{ backgroundColor: resolvedBg }}>
      {fallback2d ? (
        <Img
          src={resolvedAlbedo}
          style={{
            width: '100%',
            height: '100%',
            objectFit: 'fill',
            visibility: hideForCleanFrame0 ? 'hidden' : 'visible',
          }}
        />
      ) : (
        <canvas
          ref={canvasRef}
          width={width}
          height={height}
          style={{
            width: '100%',
            height: '100%',
            display: 'block',
            visibility: hideForCleanFrame0 ? 'hidden' : 'visible',
          }}
        />
      )}
      {!hideForCleanFrame0 && children}
      {hideForCleanFrame0 && (
        <FillLayer style={{ backgroundColor: resolvedBg }} />
      )}
    </FillLayer>
  );
};
