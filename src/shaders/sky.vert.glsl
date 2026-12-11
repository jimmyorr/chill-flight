    varying vec3 vDirection;
    void main() {
        vDirection = position.xyz;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        // Pin the dome just inside the far plane, so it can be drawn last
        // (behind everything) without hiding the 27 km far terrain ring. Not
        // exactly z = w: the water reflection's oblique projection could clip it.
        gl_Position.z = gl_Position.w * 0.99999;
    }
