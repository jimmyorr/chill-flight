  uniform float uAlpha;
  uniform float uTrip;
  uniform float uTripTime;
  varying vec3 vLocalPosition;

  // Safe and highly compatible HSV to RGB
  vec3 hsv2rgb(vec3 c) {
      vec4 K = vec4(1.0, 2.0 / 3.0, 1.0 / 3.0, 3.0);
      vec3 p = abs(fract(c.xxx + K.xyz) * 6.0 - K.www);
      return c.z * mix(K.xxx, clamp(p - K.xxx, 0.0, 1.0), c.y);
  }

  void main() {
    // Calculate radial distance from center
    float dist = length(vLocalPosition.xy);
    
    // Normalize distance between inner radius (11000) and outer radius (13000)
    float radius = clamp((dist - 11000.0) / 2000.0, 0.0, 1.0);
    
    // Map radius (0.0 to 1.0) to hue (Red to Violet)
    float hue = (1.0 - radius) * 0.8;
    
    // Smoothly fade out edges of the rainbow band
    // A Gaussian-like curve that peaks at 0.5
    float edgeFade = smoothstep(0.0, 0.5, radius) * smoothstep(1.0, 0.5, radius);
    
    // Restored saturation slightly to 0.7 for better visibility
    float sat = 0.7;
    float alpha = 0.10;
    if (uTrip > 0.001) {
      // Mushroom trip: the colours slowly roll along the arc and through
      // the band, fully saturated, with a wider, much brighter band
      float a = atan(vLocalPosition.y, vLocalPosition.x);
      hue += uTrip * (0.08 * sin(a * 3.0 - uTripTime * 0.7) + uTripTime * 0.035);
      sat = mix(0.7, 0.95, uTrip);
      edgeFade = mix(edgeFade, smoothstep(0.0, 0.25, radius) * smoothstep(1.0, 0.75, radius), uTrip);
      alpha = mix(0.10, 0.42, uTrip) * (0.85 + 0.15 * sin(uTripTime * 1.3 + a * 2.0));
    }
    vec3 color = hsv2rgb(vec3(fract(hue), sat, 1.0));
    
    gl_FragColor = vec4(color, uAlpha * edgeFade * alpha);
  }
