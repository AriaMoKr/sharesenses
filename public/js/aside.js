// Small pictures the graphics chip works out on the side, for the page to read or for another shader.
import * as THREE from 'three';

/** A small target, whose points are read as they are. @param {number} width @param {number} height */
export const createTarget = (width, height) => new THREE.WebGLRenderTarget(width, height, { depthBuffer: false, magFilter: THREE.NearestFilter, minFilter: THREE.NearestFilter });

/**
 * What fills a target as `fragmentShader` says; `at` tells it where, 0 to 1 from the lower left.
 * @param {string} fragmentShader @param {Record<string, THREE.IUniform>} uniforms
 * @param {string[]} [outs]  what it gives, for a target that takes several at once
 */
export function createFilling(fragmentShader, uniforms, outs = ['colour']) {
  const scene = new THREE.Scene();
  const material = new THREE.RawShaderMaterial({
    uniforms,
    glslVersion: THREE.GLSL3,
    vertexShader: 'precision highp float; in vec3 position; in vec2 uv; out vec2 at; void main() { at = uv; gl_Position = vec4(position, 1.0); }',
    fragmentShader: `precision highp float; precision highp int; precision highp sampler2D; precision highp sampler2DArray; in vec2 at; ${outs.map((name, i) => `layout(location = ${i}) out vec4 ${name};`).join(' ')} ${fragmentShader}`,
    depthTest: false,
    depthWrite: false,
  });
  const sheet = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  sheet.frustumCulled = false;
  scene.add(sheet);
  return scene;
}

const eye = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

/**
 * Fills a target, all but what lies outside its scissor. In VR three draws to the headset's own, and moves
 * the camera: out of the way meanwhile.
 * @param {THREE.WebGLRenderer} renderer @param {THREE.WebGLRenderTarget} target @param {THREE.Scene} filling
 * @param {number} [layer]  which of its layers, for a target that has several
 */
export function drawAside(renderer, target, filling, layer = 0) {
  const was = renderer.getRenderTarget();
  const xr = renderer.xr.enabled;
  renderer.xr.enabled = false;
  renderer.setRenderTarget(target, layer);
  renderer.render(filling, eye);
  renderer.setRenderTarget(was);
  renderer.xr.enabled = xr;
}
