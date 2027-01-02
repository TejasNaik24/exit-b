import { AdditiveBlending, BufferAttribute, BufferGeometry, Camera, GLSL3, HalfFloatType, type IUniform, LinearFilter, LinearMipmapLinearFilter, Mesh, NoBlending, Scene, ShaderMaterial, Vector2, Vector4, type WebGLRenderer, WebGLRenderTarget } from "three";
import type { Size } from "../../floor/types";
import { fullscreen } from "./glsl";

// From counted light to a picture: what the scene is drawn into, the glow around lamps, and the film at the end.

const STEPS = 6; // Each one is half as big as the one before.

export type Film = {
  resize(pixels: Size): void;
  /** What the floor reflects gets drawn into this one, at half the size. */
  below: WebGLRenderTarget;
  scene: WebGLRenderTarget;
  /** `shade` is the part of the picture words lie on, from 0 to 1, with y up. It's a little darker there. */
  develop(shade: Vector4, amount: number): void;
  dispose(): void;
};

export function createFilm(renderer: WebGLRenderer): Film {
  const target = (samples = 0, depthBuffer = false) => new WebGLRenderTarget(1, 1, { type: HalfFloatType, samples, depthBuffer, minFilter: LinearFilter, magFilter: LinearFilter });
  const scene = target(4, true);
  const below = target(0, true);
  below.texture.minFilter = LinearMipmapLinearFilter;
  below.texture.generateMipmaps = true;
  const steps = Array.from({ length: STEPS }, () => target());

  const triangle = new BufferGeometry();
  triangle.setAttribute("position", new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  const camera = new Camera();
  const pass = (fragmentShader: string, uniforms: Record<string, IUniform>, isAdded = false) => {
    const material = new ShaderMaterial({ glslVersion: GLSL3, vertexShader: fullscreen, fragmentShader, uniforms, depthTest: false, depthWrite: false, transparent: isAdded, blending: isAdded ? AdditiveBlending : NoBlending, premultipliedAlpha: true });
    const mesh = new Mesh(triangle, material);
    mesh.frustumCulled = false;
    return { material, scene: new Scene().add(mesh) };
  };
  const down = pass(shrink, { uFrom: { value: null }, uTexel: { value: new Vector2() }, uIsFirst: { value: 1 } });
  const up = pass(grow, { uFrom: { value: null }, uTexel: { value: new Vector2() }, uAmount: { value: 1 } }, true);
  const last = pass(print, { uScene: { value: scene.texture }, uGlow: { value: steps[0].texture }, uShade: { value: new Vector4() }, uShaded: { value: 0 }, uPixels: { value: new Vector2() } });
  const draw = ({ scene: what }: { scene: Scene }, to: WebGLRenderTarget | null) => {
    renderer.setRenderTarget(to);
    renderer.render(what, camera);
  };

  return {
    scene, below,
    resize({ width, height }) {
      scene.setSize(width, height);
      below.setSize(Math.max(1, width >> 1), Math.max(1, height >> 1));
      steps.forEach((step, i) => step.setSize(Math.max(1, width >> (i + 1)), Math.max(1, height >> (i + 1))));
      last.material.uniforms.uPixels.value.set(width, height);
    },
    develop(shade, amount) {
      let from = scene;
      for (const step of steps) {
        down.material.uniforms.uFrom.value = from.texture;
        down.material.uniforms.uTexel.value.set(1 / from.width, 1 / from.height);
        down.material.uniforms.uIsFirst.value = Number(from === scene);
        draw(down, step);
        from = step;
      }
      for (let i = STEPS - 1; i > 0; i--) {
        up.material.uniforms.uFrom.value = steps[i].texture;
        up.material.uniforms.uTexel.value.set(1 / steps[i].width, 1 / steps[i].height);
        up.material.uniforms.uAmount.value = 0.82;
        draw(up, steps[i - 1]);
      }
      last.material.uniforms.uShade.value.copy(shade);
      last.material.uniforms.uShaded.value = amount;
      draw(last, null);
    },
    dispose() {
      for (const one of [scene, below, ...steps]) one.dispose();
      for (const { material } of [down, up, last]) material.dispose();
      triangle.dispose();
    },
  };
}

const shrink = /* glsl */ `
precision highp float;
in vec2 vUv;
out vec4 color;
uniform sampler2D uFrom;
uniform vec2 uTexel;
uniform float uIsFirst;
vec3 take(vec2 off) {
  vec4 from = texture(uFrom, vUv + off * uTexel);
  // Only lamps glow. One very bright pixel alone can't start to sparkle.
  if (uIsFirst < 0.5) return from.rgb;
  float most = max(from.r, max(from.g, from.b));
  return from.rgb * from.a * smoothstep(0.55, 1.3, most) / (1.0 + 0.12 * most);
}
void main() {
  vec3 sum = take(vec2(0.0)) * 0.125;
  sum += (take(vec2(-1.0, -1.0)) + take(vec2(1.0, -1.0)) + take(vec2(-1.0, 1.0)) + take(vec2(1.0, 1.0))) * 0.125;
  sum += (take(vec2(-2.0, 0.0)) + take(vec2(2.0, 0.0)) + take(vec2(0.0, -2.0)) + take(vec2(0.0, 2.0))) * 0.0625;
  sum += (take(vec2(-2.0, -2.0)) + take(vec2(2.0, -2.0)) + take(vec2(-2.0, 2.0)) + take(vec2(2.0, 2.0))) * 0.03125;
  color = vec4(sum, 1.0);
}`;

const grow = /* glsl */ `
precision highp float;
in vec2 vUv;
out vec4 color;
uniform sampler2D uFrom;
uniform vec2 uTexel;
uniform float uAmount;
void main() {
  vec3 sum = vec3(0.0);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    float weight = (x == 0 ? 2.0 : 1.0) * (y == 0 ? 2.0 : 1.0) / 16.0;
    sum += weight * texture(uFrom, vUv + vec2(x, y) * uTexel).rgb;
  }
  color = vec4(sum * uAmount, 1.0);
}`;

const print = /* glsl */ `
precision highp float;
in vec2 vUv;
out vec4 color;
uniform sampler2D uScene, uGlow;
uniform vec4 uShade;
uniform float uShaded;
uniform vec2 uPixels;
/** How film answers to light (Stephen Hill's fit of ACES). Very bright green turns white in the middle, like a real lamp. */
vec3 film(vec3 x) {
  const mat3 IN = mat3(0.59719, 0.076, 0.0284, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777);
  const mat3 OUT = mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602);
  x = IN * x;
  x = (x * (x + 0.0245786) - 0.000090537) / (x * (0.983729 * x + 0.4329510) + 0.238081);
  return clamp(OUT * x, 0.0, 1.0);
}
float random(vec2 at) { return fract(52.9829189 * fract(dot(at, vec2(0.06711056, 0.00583715)))); }
void main() {
  vec3 light = texture(uScene, vUv).rgb + texture(uGlow, vUv).rgb * 0.2;
  vec2 off = max(abs(vUv - uShade.xy) - uShade.zw, 0.0) * vec2(uPixels.x / uPixels.y, 1.0);
  light *= 1.0 - uShaded * (1.0 - smoothstep(0.0, 0.34, length(off)));
  vec2 corner = (vUv - 0.5) * 2.0;
  light *= 1.0 - 0.16 * dot(corner, corner) * 0.5;
  vec3 seen = film(light * 1.05);
  seen = mix(seen * 12.92, 1.055 * pow(seen, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, seen));
  // A little grain that stands still, so dark places have no bands.
  float grain = random(gl_FragCoord.xy) + random(gl_FragCoord.yx + 17.0) - 1.0;
  color = vec4(seen + grain * 1.4 / 255.0, 1.0);
}`;
