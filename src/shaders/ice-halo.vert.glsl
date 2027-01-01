varying vec3 vRayDir;

void main() {
  vec4 worldPos = modelMatrix * vec4(position, 1.0);
  vRayDir = worldPos.xyz - cameraPosition;
  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
