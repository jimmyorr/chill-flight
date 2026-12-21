    varying vec3 vDirection;
    void main() {
        vDirection = position.xyz;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        // Pin the dome to the far plane, so it can be drawn last (behind
        // everything) without hiding the 27 km far terrain ring. Under
        // reversed depth (near = 1, far = 0), exact 0.0 stays behind every
        // finite vertex and passes GreaterEqual against the cleared buffer;
        // under standard depth, keep slightly inside z = w so clipping never
        // drops it.
        #ifdef USE_REVERSED_DEPTH_BUFFER
            gl_Position.z = 0.0;
        #else
            gl_Position.z = gl_Position.w * 0.99999;
        #endif
    }
