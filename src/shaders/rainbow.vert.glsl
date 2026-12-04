  uniform float uTrip;
  uniform float uTripTime;
  varying vec3 vLocalPosition;
  void main() {
    vLocalPosition = position;
    vec3 p = position;
    // Mushroom trip: the arc breathes and ripples along its length
    if (uTrip > 0.001) {
      float a = atan(p.y, p.x);
      p.xy *= 1.0 + uTrip * (0.035 * sin(a * 5.0 + uTripTime * 0.9)
                           + 0.025 * sin(uTripTime * 0.52));
    }
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }
