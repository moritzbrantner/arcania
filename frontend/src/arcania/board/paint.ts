// The materials of the board. Models have no colours of their own: a corner
// carries its slot's colour (`tint`), the kit's picture how light a brush
// would leave the spot.
import {
  AdditiveBlending,
  Color,
  DoubleSide,
  MeshStandardMaterial,
  ShaderMaterial,
  type Texture,
} from "three";

export type Finish = {
  /** Light on the outline, in the side's colour. */
  rim: { value: Color };
  /** White for a moment when something hits. */
  flash: { value: number };
  /** 1 shows it whole, 0 has burnt it away. */
  whole: { value: number };
  /** 1 for somebody who has nothing left to do this turn. */
  spent: { value: number };
  /** How strongly the glowing parts shine. */
  shine: { value: number };
};
export const finish = (rim = 0x000000): Finish => ({
  rim: { value: new Color(rim) },
  flash: { value: 0 },
  whole: { value: 1 },
  spent: { value: 0 },
  shine: { value: 1 },
});

/** Paint on a figure, a building or a stone. */
export function painted(tone: Texture, look: Finish) {
  const material = new MeshStandardMaterial({
    map: tone,
    roughness: 0.62,
    metalness: 0,
  });
  material.customProgramCacheKey = () => "arcania-painted";
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, look);
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nattribute vec4 tint;\nvarying vec4 vTint;\nvarying vec3 vSpot;",
      )
      .replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nvTint = tint;\nvSpot = position;",
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        /* glsl */ `#include <common>
        varying vec4 vTint;
        varying vec3 vSpot;
        uniform vec3 rim;
        uniform float flash;
        uniform float whole;
        uniform float spent;
        uniform float shine;
        float speck(vec3 p) {
          return fract(sin(dot(floor(p * 34.0), vec3(12.9, 78.2, 37.7))) * 43758.5);
        }`,
      )
      .replace(
        "#include <map_fragment>",
        /* glsl */ `
        float burn = whole < 1.0 ? speck(vSpot) - whole : -1.0;
        if (burn > 0.0) discard;
        float tone = texture2D(map, vMapUv).g / 0.31;
        // Shade runs into violet, as glazes do, not into grey.
        vec3 body = vTint.rgb * mix(vec3(0.72, 0.62, 1.05) * tone, vec3(tone), smoothstep(0.1, 0.9, tone));
        body = mix(body, vec3(dot(body, vec3(0.3, 0.6, 0.1))) * vec3(0.5, 0.58, 0.72), spent * 0.5 * (1.0 - vTint.a));
        diffuseColor.rgb = body * (1.0 - vTint.a * 0.6);`,
      )
      .replace(
        "#include <emissivemap_fragment>",
        /* glsl */ `
        totalEmissiveRadiance += vTint.rgb * vTint.a * tone * shine * 0.8;
        float edge = 1.0 - max(0.0, dot(normal, normalize(vViewPosition)));
        totalEmissiveRadiance += rim * pow(edge, 3.2) * (1.0 - vTint.a);
        totalEmissiveRadiance += vec3(1.0, 0.93, 0.8) * flash;
        if (burn > -0.09) totalEmissiveRadiance += vec3(1.6, 0.8, 0.25) * step(whole, 0.999);`,
      );
  };
  return material;
}

/**
 * The ring round a base: whose it is, how much life is left, whether it can
 * still act. A second seat of a team has a broken one.
 */
export function ringed(light: number, mate: boolean) {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    uniforms: {
      light: { value: new Color(light) },
      mate: { value: mate ? 1 : 0 },
      life: { value: 1 },
      ready: { value: 0 },
      chosen: { value: 0 },
      time: { value: 0 },
      opacity: { value: 1 },
    },
    vertexShader: /* glsl */ `
      varying vec2 at;
      void main() {
        at = position.xy;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 at;
      uniform vec3 light;
      uniform float mate, life, ready, chosen, time, opacity;
      void main() {
        float r = length(at);
        // Life runs clockwise from the front.
        float turn = fract(atan(at.x, -at.y) / 6.2831853 + 1.0);
        float band = smoothstep(0.352, 0.366, r) * smoothstep(0.428, 0.414, r);
        float dash = mix(1.0, step(0.26, fract(turn * 12.0)), mate);
        float left = step(turn, life);
        vec3 colour = mix(vec3(0.16, 0.03, 0.05), light, left);
        float bright = mix(0.55, 0.95 + 0.25 * sin(time * 3.4), ready);
        float halo = smoothstep(0.36, 0.40, r) * smoothstep(0.50, 0.40, r) * (0.35 * ready + 0.8 * chosen);
        float a = band * dash * mix(0.75, 1.0, left) + halo * 0.7;
        gl_FragColor = vec4(mix(light, colour, band) * mix(1.0, bright * 1.25, band * left), a * opacity);
        #include <colorspace_fragment>
      }`,
  });
}

/** Light without a body: marks on the ground, beams, waves. */
export function light(colour: number, opacity = 1) {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    blending: AdditiveBlending,
    uniforms: {
      colour: { value: new Color(colour) },
      opacity: { value: opacity },
    },
    vertexShader: /* glsl */ `
      attribute float strength;
      varying float vStrength;
      void main() {
        vStrength = strength;
        vec4 at = vec4(position, 1.0);
        #ifdef USE_INSTANCING
        at = instanceMatrix * at;
        #endif
        gl_Position = projectionMatrix * modelViewMatrix * at;
      }`,
    fragmentShader: /* glsl */ `
      varying float vStrength;
      uniform vec3 colour;
      uniform float opacity;
      void main() {
        gl_FragColor = vec4(colour, vStrength * opacity);
        #include <colorspace_fragment>
      }`,
  });
}
