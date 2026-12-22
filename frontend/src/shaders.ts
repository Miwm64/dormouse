// Используются в viewer.ts.

// Сколько маркеров поместится (должно быть больше MAX_HEAT_POINTS: ещё одно место
// под точку, которую сейчас ставят)
export const MAX_MARKERS = 32;

// Пятна точек нагрева, нарисованные прямо на поверхности: закрашиваем всё, что ближе
// радиуса к центру точки. Поэтому пятно повторяет любую форму, не может висеть в воздухе,
// пропадает вместе со срезанной частью и видно на плоскости среза.
const markersGlsl = /* glsl */ `
uniform vec3 uSize;
const int MAX_MARKERS = ${MAX_MARKERS};
uniform vec4 uMarkerPos[MAX_MARKERS];   // xyz: центр в ячейках, w: радиус
uniform vec4 uMarkerColor[MAX_MARKERS]; // rgb: цвет, a: насколько заметно
uniform int uMarkerCount;

vec3 withMarkers(vec3 color, vec3 cell) {
    for (int i = 0; i < MAX_MARKERS; i++) {
        if (i >= uMarkerCount) break;
        float r = uMarkerPos[i].w;
        float d = distance(cell, uMarkerPos[i].xyz);
        if (d < r) {
            float edge = smoothstep(r - 0.25, r, d); // у края пятно ярче
            color = mix(color, uMarkerColor[i].rgb, uMarkerColor[i].a * mix(0.6, 1.0, edge));
        }
    }
    return color;
}
`;
// для освещения и граней
const lightingGlsl = /* glsl */ `
varying vec3 vWorld;

vec3 withLight(vec3 color) {
    vec3 n = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
    vec3 v = normalize(vWorld - cameraPosition);
    n = faceforward(n, v, n);                          // нормаль всегда смотрит к камере
    float diff = max(dot(n, normalize(vec3(0.35, 0.85, 0.4))), 0.0);
    float rim = pow(1.0 - max(dot(n, -v), 0.0), 3.0);  // светлая кромка по силуэту
    return color * (0.45 + 0.65 * diff) + rim * 0.25;
}
`;

// Фигура
export const figureVertex = /* glsl */ `
uniform vec3 uSize;
varying vec3 vCoord;
varying vec3 vWorld;
void main() {
    // позиция точки на фигуре (координата внутри текстуры (0..1))
    vCoord = position / uSize + 0.5;
    vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

export const figureFragment = /* glsl */ `
precision highp sampler3D;
uniform sampler3D uData;
uniform sampler2D uPalette;
uniform float uCut;
varying vec3 vCoord;
${markersGlsl}
${lightingGlsl}

void main() {
    if (uCut < 1.0 && vCoord.y > uCut) discard; // эта часть фигуры срезана

    float t = texture(uData, vCoord).r; // температура 0..1 на шкале T_MIN..T_MAX
    vec3 color = texture(uPalette, vec2((t * 255.0 + 0.5) / 256.0, 0.5)).rgb;
    gl_FragColor = vec4(withMarkers(withLight(color), vCoord * uSize), 1.0);
}
`;

// Плоскость среза
export const capVertex = /* glsl */ `
uniform vec3 uSize;
uniform float uCut;
varying vec3 vCoord;
varying vec3 vWorld;
void main() {
    // x и z берём с плоскости, а высота в текстуре всегда равна срезу
    vCoord = vec3(position.x / uSize.x + 0.5, uCut, position.z / uSize.z + 0.5);
    vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

export const capFragment = /* glsl */ `
precision highp sampler3D;
uniform sampler3D uData;
uniform sampler2D uCapMask;
uniform sampler2D uPalette;
varying vec3 vCoord;
${markersGlsl}
${lightingGlsl}

void main() {
    if (texture(uCapMask, vCoord.xz).r < 0.02) discard; // в этом месте среза тела нет

    float t = texture(uData, vCoord).r;
    vec3 color = texture(uPalette, vec2((t * 255.0 + 0.5) / 256.0, 0.5)).rgb;
    gl_FragColor = vec4(withMarkers(withLight(color), vCoord * uSize), 1.0);
}
`;