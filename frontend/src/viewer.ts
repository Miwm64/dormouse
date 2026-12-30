import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { makePaletteTexture } from './ui/palette';
import { makeGeometry, isInside, type Shape } from './data/shapes';
import type { GridData, Point3D } from './data/data';
import {estimateTemperatureAt, getTemperatureAt, getNearestCellPointAt, sceneCoordinates} from './data/data';
import { MAX_MARKERS, figureVertex, figureFragment, capVertex, capFragment } from './shaders';

export type Marker = {
    position: Point3D;
    radius: number; // в ячейках
    color?: string;
    state: 'saved' | 'selected' | 'preview';
};

export type Viewer = {
    maxTextureSize: number;
    showShape(shape: Shape, data: GridData): void;

    updateTemperatures(bytes: Uint8Array): void;

    // пятна точек нагрева (прежние заменяются)
    setMarkers(markers: Marker[]): void;

    //срез
    setCut(fraction: number, axis: keyof Point3D): void;
    resetView(): void;
    setGridVisible(visible: boolean): void;
    setLighting(enabled: boolean): void;

    /** Ждать клика по фигуре или по срезу. После первого клика вызовет onPick и сам выключится. */
    startPicking(onPick: (point: Point3D) => void): void;

    /** Выключить режим выбора точки. */
    stopPicking(): void;

    /** Изменить оформление фона и сетки сцены. */
    setTheme(theme: 'dark' | 'light'): void;
};

// Цвет пятна: красный, зелёный, синий, насколько заметно (всё от 0 до 1)
const MARKER_COLORS: Record<Marker['state'], [number, number, number, number]> = {
    saved: [0.73, 0.73, 0.73, 0.5],
    selected: [1.0, 0.54, 0.24, 0.8],
    preview: [0.24, 0.86, 1.0, 0.7],
};

export function createViewer(container: HTMLElement, onProbeChange: (point: Point3D | null) => void): Viewer {
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x111419); //фон 0x111111 - чёрный
    //scene.add(new THREE.AxesHelper(200));

    // Сетка под фигурой; её размер и положение обновляются в showShape().
    const divisions = 100;
    const gridHelper = new THREE.GridHelper(1, divisions, 0x68737d, 0x414b55);
    gridHelper.position.y = -0.02;

    // Плавное затухание сетки по расстоянию до камеры. Сетка остаётся
    // в мировых координатах, поэтому при движении камеры снова проявляется.
    const gridFadeUniforms = {
        uGridFadeStart: { value: 10 },
        uGridFadeEnd: { value: 20 },
    };
    const gridMaterialsForFade = Array.isArray(gridHelper.material)
        ? gridHelper.material
        : [gridHelper.material];
    for (const material of gridMaterialsForFade) {
        material.transparent = true;
        material.depthWrite = false;
        material.onBeforeCompile = (shader: Parameters<THREE.Material['onBeforeCompile']>[0]) => {
            shader.uniforms.uGridFadeStart = gridFadeUniforms.uGridFadeStart;
            shader.uniforms.uGridFadeEnd = gridFadeUniforms.uGridFadeEnd;
            shader.vertexShader = shader.vertexShader.replace(
                '#include <common>',
                '#include <common>\nvarying vec3 vGridWorldPosition;'
            ).replace(
                '#include <begin_vertex>',
                '#include <begin_vertex>\nvGridWorldPosition = (modelMatrix * vec4(transformed, 1.0)).xyz;'
            );
            shader.fragmentShader = shader.fragmentShader.replace(
                '#include <common>',
                '#include <common>\nvarying vec3 vGridWorldPosition;\nuniform float uGridFadeStart;\nuniform float uGridFadeEnd;'
            ).replace(
                '#include <color_fragment>',
                '#include <color_fragment>\nfloat gridCameraDistance = length(vGridWorldPosition.xz - cameraPosition.xz);\nfloat gridFade = 1.0 - smoothstep(uGridFadeStart, uGridFadeEnd, gridCameraDistance);\ndiffuseColor.a *= gridFade;'
            );
        };
        material.customProgramCacheKey = () => 'grid-distance-fade-v1';
        material.needsUpdate = true;
    }
    scene.add(gridHelper);



    //1 - временное, настоящее ставится в ResizeObserver
    const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 1000);

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    // нужно, чтобы линии рёбер обрезались вместе со срезом фигуры
    renderer.localClippingEnabled = true;
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);

    new ResizeObserver(([entry]) => {
        const { width, height } = entry.contentRect;
        if (width === 0 || height === 0) return;
        renderer.setSize(width, height);
        camera.aspect = width / height;
        camera.updateProjectionMatrix();
        renderer.render(scene, camera);
    }).observe(container);

    // Форма среза: картинка 256 x 256 «в этой точке плоскости есть тело или нет».
    // Считается по той же функции isInside, что и маска для бека, поэтому крышка
    // совпадает с самой фигурой, а не со ступенчатой сеткой ячеек.
    const CAP_SIZE = 256;
    const capBytes = new Uint8Array(CAP_SIZE * CAP_SIZE);
    const capMask = new THREE.DataTexture(capBytes, CAP_SIZE, CAP_SIZE, THREE.RedFormat, THREE.UnsignedByteType);
    // линейная выборка слегка расширяет край, это закрывает щели между крышкой и стенками
    capMask.minFilter = THREE.LinearFilter;
    capMask.magFilter = THREE.LinearFilter;
    capMask.unpackAlignment = 1;

    // Значения для шейдеров: общие у фигуры и плоскости среза
    const uniforms = {
        uLighting: { value: true },
        uData: { value: null as THREE.Data3DTexture | null },
        uCapMask: { value: capMask },
        uPalette: { value: makePaletteTexture() },
        uSize: { value: new THREE.Vector3(1, 1, 1) },
        uCut: { value: 1 },
        uAxis: { value: new THREE.Vector3(0, 1, 0) },
        uMarkerPos: { value: Array.from({ length: MAX_MARKERS }, () => new THREE.Vector4()) },
        uMarkerColor: { value: Array.from({ length: MAX_MARKERS }, () => new THREE.Vector4()) },
        uMarkerCount: { value: 0 },
    };

    const material = new THREE.ShaderMaterial({
        side: THREE.DoubleSide, // рисуем обе стороны граней, чтобы не зависеть от порядка вершин
        uniforms,
        vertexShader: figureVertex,
        fragmentShader: figureFragment,
        // отодвигаем грани чуть назад, чтобы линии рёбер не мерцали (z-fighting)
        polygonOffset: true,
        polygonOffsetFactor: 1,
        polygonOffsetUnits: 1,
    });

    const figure = new THREE.Mesh(new THREE.BufferGeometry(), material);
    scene.add(figure);

    // Линии рёбер. Плоскость отсекает рёбра за срезом.
    const cutPlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 1);
    const edgeMaterial = new THREE.LineBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.5,
        clippingPlanes: [cutPlane],
    });
    const edges = new THREE.LineSegments(new THREE.BufferGeometry(), edgeMaterial);
    scene.add(edges);

    // Плоскость среза
    const capMaterial = new THREE.ShaderMaterial({
        side: THREE.DoubleSide,
        uniforms,
        vertexShader: capVertex,
        fragmentShader: capFragment,
    });

    const cap = new THREE.Mesh(new THREE.PlaneGeometry(), capMaterial);
    cap.visible = false; // пока нет среза - плоскость не нужна
    scene.add(cap);

    let currentShape: Shape = 'cube';
    let cutFraction = 1;
    let gridSize = { x: 1, y: 1, z: 1 }; // размеры сетки в ячейках

    let cutAxis: keyof Point3D = 'y';
    const capPoint = new THREE.Vector3();

    // Одинаковое соответствие UV координатам тела для вершин и маски среза.
    function onCap(u: number, v: number) {
        if (cutAxis === 'x') return capPoint.set(cutFraction, u, v);
        if (cutAxis === 'y') return capPoint.set(u, cutFraction, v);
        return capPoint.set(u, v, cutFraction);
    }

    function placeCap() {
        cap.visible = cutFraction < 1;
        const axis = uniforms.uAxis.value;
        axis.set(0, 0, 0);
        axis[cutAxis] = 1;
        cutPlane.normal.copy(axis).negate();
        cutPlane.constant = cutFraction * gridSize[cutAxis];
        if (!cap.visible) return;

        const { position, uv } = cap.geometry.attributes;
        for (let i = 0; i < position.count; i++) {
            const p = onCap(uv.getX(i), uv.getY(i)).multiply(uniforms.uSize.value);
            position.setXYZ(i, p.x, p.y, p.z);
        }
        position.needsUpdate = true;
        cap.geometry.computeBoundingSphere();
        for (let j = 0; j < CAP_SIZE; j++) {
            for (let i = 0; i < CAP_SIZE; i++) {
                const p = onCap((i + 0.5) / CAP_SIZE, (j + 0.5) / CAP_SIZE);
                capBytes[i + CAP_SIZE * j] = isInside(currentShape, p.x, p.y, p.z) ? 255 : 0;
            }
        }
        capMask.needsUpdate = true;
    }

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let pickCallback: ((point: Point3D) => void) | null = null;
    let downX = 0;
    let downY = 0;

    // --- температура при наведении ---
    const tooltip = document.createElement('div');
    tooltip.style.cssText = `
        position: fixed;
        pointer-events: none;
        padding: 4px 8px;
        border-radius: 4px;
        background: rgba(0,0,0,0.75);
        color: #fff;
        font: 12px/1.3 system-ui, sans-serif;
        z-index: 20;
        display: none;
        white-space: nowrap;
    `;
    document.body.appendChild(tooltip);

    let lastHoverMs = 0;
    let hoverClientX = 0;
    let hoverClientY = 0;
    let hoverActive = false;

    // Общий raycast для клика и hover
    function hitAt(clientX: number, clientY: number): Point3D | undefined {
        const rect = renderer.domElement.getBoundingClientRect();
        pointer.set(
            ((clientX - rect.left) / rect.width) * 2 - 1,
            -((clientY - rect.top) / rect.height) * 2 + 1,
        );
        raycaster.setFromCamera(pointer, camera);

        const hit = raycaster
            .intersectObjects(cap.visible ? [figure, cap] : [figure])
            .find(({ object, point, uv }) => {
                if (object !== cap) return point[cutAxis] <= cutPlane.constant + 1e-6;
                if (!uv) return false;
                const p = onCap(uv.x, uv.y);
                return isInside(currentShape, p.x, p.y, p.z);
            });
        if (!hit) return;
        if (hit.object === cap) hit.point[cutAxis] = cutPlane.constant;
        // На внешней грани округление при пересечении луча может вывести точку за сетку.
        return {
            x: THREE.MathUtils.clamp(hit.point.x, 0, gridSize.x),
            y: THREE.MathUtils.clamp(hit.point.y, 0, gridSize.y),
            z: THREE.MathUtils.clamp(hit.point.z, 0, gridSize.z),
        };
    }

    let probe: Point3D | null = null;
    let probeSnapped = false;
    const pin = document.createElement('div');
    pin.className = 'temperature-pin';
    pin.hidden = true;

    const pinText = document.createElement('span');
    pinText.className = 'temperature-pin-text';

    const pinClose = document.createElement('button');
    pinClose.type = 'button';
    pinClose.className = 'temperature-pin-close';
    pinClose.textContent = '×';
    pinClose.title = 'Закрыть измерение';
    pinClose.setAttribute('aria-label', 'Закрыть измерение');
    pinClose.addEventListener('pointerdown', (event) => {
        event.stopPropagation();
    });

    pinClose.addEventListener('click', (event) => {
        event.stopPropagation();
        selectProbe(null);
    });

    pin.append(pinText, pinClose);
    container.append(pin);

    function refreshProbe() {
        if (!probe) return;

        const temperature = getTemperatureAt(probe);

        if (temperature === null) {
            pinText.textContent = 'Нет данных';
            return;
        }

        pinText.textContent =
            `${temperature.toFixed(2)} °C\n${sceneCoordinates(probe)}` +
            (probeSnapped
                ? '\n⚠ Точка привязана к ближайшей расчётной ячейке'
                : '');
    }

    function selectProbe(point: Point3D | null, snapped = false) {
        if (probe === point && probeSnapped === snapped) return;

        probe = point;
        probeSnapped = snapped;

        onProbeChange(point);
        pin.hidden = !point;
        refreshProbe();
    }

    const projected = new THREE.Vector3();
    function placeProbe() {
        if (!probe) return;
        projected.copy(probe).project(camera);
        pin.hidden = !!pickCallback || probe[cutAxis] > cutPlane.constant + 1e-6 ||
            Math.max(Math.abs(projected.x), Math.abs(projected.y), Math.abs(projected.z)) > 1;
        pin.style.left = `${(1 + projected.x) * 50}%`;
        pin.style.top = `${(1 - projected.y) * 50}%`;
    }

    function refreshHoverTemp() {
        const point = hoverActive && !pickCallback ? hitAt(hoverClientX, hoverClientY) : undefined;
        if (!point) {
            tooltip.style.display = 'none';
            return;
        }

        const temp = estimateTemperatureAt(point);
        if (temp == null) {
            tooltip.style.display = 'none';
            return;
        }

        tooltip.textContent = `≈ ${Math.round(temp)} °C`;
        tooltip.style.display = 'block';
        tooltip.style.left = `${hoverClientX + 12}px`;
        tooltip.style.top = `${hoverClientY + 12}px`;
    }

    renderer.domElement.addEventListener('pointerdown', (event) => {
        downX = event.clientX;
        downY = event.clientY;
    });

    renderer.domElement.addEventListener('pointerup', (event) => {
        if (event.button !== 0) return;

        // Если мышь заметно сдвинули, это было вращение камеры.
        if (Math.hypot(event.clientX - downX, event.clientY - downY) > 5) return;

        const point = hitAt(event.clientX, event.clientY);

        if (!pickCallback) {
            if (!point) {
                selectProbe(null);
                return;
            }

            // Сначала пробуем измерить температуру в точке клика.
            if (getTemperatureAt(point) !== null) {
                selectProbe(point);
                return;
            }

            // Если точка не расчётная — ищем ближайшую точку внутри тела.
            const nearest = getNearestCellPointAt(point);

            if (nearest) {
                selectProbe(nearest, true);
            }

            return;
        }

        // В режиме размещения источника нагрева оставляем исходные координаты.
        if (!point) return;

        const callback = pickCallback;
        stopPicking();
        callback(point);
    });

    renderer.domElement.addEventListener('pointermove', (event) => {
        hoverClientX = event.clientX;
        hoverClientY = event.clientY;
        hoverActive = !pickCallback;
        lastHoverMs = performance.now();
        refreshHoverTemp();
    });

    renderer.domElement.addEventListener('pointerleave', () => {
        hoverActive = false;
        tooltip.style.display = 'none';
    });

    function stopPicking() {
        pickCallback = null;
        renderer.domElement.style.cursor = '';
    }

    let texture: THREE.Data3DTexture | null = null;
    let textureBytes: Uint8Array | null = null;

    function setTheme(theme: 'dark' | 'light') {
        const dark = theme === 'dark';

        scene.background = new THREE.Color(dark ? 0x111419 : 0xeaf2fb);

        // GridHelper хранит цвета линий в вершинах. Цвет материала лишь умножает их.
        const colors = gridHelper.geometry.getAttribute('color');
        const axis = new THREE.Color(dark ? 0x68737d : 0x7898b8);
        const line = new THREE.Color(dark ? 0x414b55 : 0xb5c9dc);
        for (let i = 0; i < colors.count; i++) {
            const middle = Math.floor(i / 4) === divisions / 2;
            const color = middle ? axis : line;
            colors.setXYZ(i, color.r, color.g, color.b);
        }
        colors.needsUpdate = true;

        // линии рёбер: светлые на тёмном фоне, тёмные на светлом
        edgeMaterial.color.set(dark ? 0xffffff : 0x1a2433);
        edgeMaterial.opacity = dark ? 0.5 : 0.7;

        renderer.render(scene, camera);
    }

    function animate() {
        requestAnimationFrame(animate);
        controls.update();
        placeProbe();

        // температура обновляется и без движения мыши (шаги симуляции)
        if (hoverActive && !pickCallback) {
            const now = performance.now();
            if (now - lastHoverMs >= 40) {
                lastHoverMs = now;
                refreshHoverTemp();
            }
        }

        renderer.render(scene, camera);
    }
    animate();

    const gl = renderer.getContext();
    return {
        maxTextureSize: gl.getParameter(WebGL2RenderingContext.MAX_3D_TEXTURE_SIZE),
        showShape(shape, { lengthX, lengthY, lengthZ, bytes }) {
            selectProbe(null);
            texture?.dispose();

            textureBytes = bytes.slice();
            texture = new THREE.Data3DTexture(textureBytes, lengthX, lengthY, lengthZ);
            texture.format = THREE.RedFormat;
            texture.type = THREE.UnsignedByteType;
            texture.minFilter = THREE.LinearFilter;
            texture.magFilter = THREE.LinearFilter; //THREE.NearestFilter THREE.LinearFilter
            texture.unpackAlignment = 1;
            texture.needsUpdate = true;

            uniforms.uData.value = texture;
            uniforms.uSize.value.set(lengthX, lengthY, lengthZ);

            currentShape = shape;
            const resize = gridSize.x !== lengthX || gridSize.y !== lengthY || gridSize.z !== lengthZ;
            gridSize = { x: lengthX, y: lengthY, z: lengthZ };

            // Сетка лежит под основанием фигуры и масштабируется под её габариты.
            // Дистанция затухания масштабируется вместе с размером модели.
            const sceneScale = Math.max(lengthX, lengthY, lengthZ);
            gridFadeUniforms.uGridFadeStart.value = Math.max(1, sceneScale * 1.5);
            gridFadeUniforms.uGridFadeEnd.value = Math.max(2, sceneScale * 4);
            camera.far = Math.max(1000, sceneScale * 50);
            camera.updateProjectionMatrix();
            gridHelper.scale.set(10 * sceneScale, 1, 10 * sceneScale);
            gridHelper.position.set(lengthX / 2, -0.02, lengthZ / 2);

            placeCap();

            figure.geometry.dispose();
            figure.geometry = makeGeometry(shape, lengthX, lengthY, lengthZ);
            figure.position.set(lengthX / 2, lengthY / 2, lengthZ / 2);
            controls.target.set(lengthX / 2, lengthY / 2, lengthZ / 2);

            // рёбра по резким переломам геометрии (порог угла 30°)
            edges.geometry.dispose();
            edges.geometry = new THREE.EdgesGeometry(figure.geometry, 30);
            edges.position.copy(figure.position);

            if (resize) {
                camera.position.set(1.5, 1.2, 1.5).multiplyScalar(sceneScale).add(controls.target);
                controls.update();
                controls.saveState();
            }
        },

        updateTemperatures(bytes) {
            if (!texture || !textureBytes) {
                throw new Error('updateTemperatures: сначала нужно вызвать showShape');
            }
            if (bytes.length !== textureBytes.length) {
                throw new Error('updateTemperatures: размер данных не совпадает с размером сетки');
            }
            refreshProbe();
            textureBytes.set(bytes);
            texture.needsUpdate = true;
        },

        // Маркеры рисует шейдер: здесь только записываем его входные данные
        setMarkers(markers) {
            const shown = markers.slice(0, MAX_MARKERS);
            shown.forEach((marker, i) => {
                const { x, y, z } = marker.position;
                uniforms.uMarkerPos.value[i].set(x, y, z, marker.radius);
                const rgba = uniforms.uMarkerColor.value[i];
                rgba.set(...MARKER_COLORS[marker.state]);
                if (marker.color) {
                    const rgb = new THREE.Color().setStyle(marker.color, THREE.LinearSRGBColorSpace);
                    rgba.set(rgb.r, rgb.g, rgb.b, rgba.w);
                }
            });
            uniforms.uMarkerCount.value = shown.length;
        },

        setGridVisible(visible) {
            gridHelper.visible = visible;
        },

        setLighting(enabled) {
            uniforms.uLighting.value = enabled;
        },

        resetView() {
            controls.reset();
        },

        setCut(fraction, axis) {
            cutAxis = axis;
            cutFraction = Math.min(Math.max(fraction, 0), 1);
            uniforms.uCut.value = cutFraction;
            placeCap();
        },

        startPicking(onPick) {
            pickCallback = onPick;
            pin.hidden = true;
            hoverActive = false;
            tooltip.style.display = 'none';
            renderer.domElement.style.cursor = 'crosshair';
        },

        stopPicking,

        setTheme,
    };
}
