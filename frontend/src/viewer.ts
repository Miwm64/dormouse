import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { makePaletteTexture } from './ui/palette';
import { makeGeometry, type Shape } from './data/shapes';
import type { GridData, SurfacePoint } from './data/data';

export type Marker = {
    position: SurfacePoint;
    radius: number; // в ячейках
    state: 'saved' | 'selected' | 'preview';
};

export type Viewer = {
    showShape(shape: Shape, data: GridData): void;

    updateTemperatures(bytes: Uint8Array): void;

    setMarkers(markers: Marker[]): void;

    //срез
    setCut(fraction: number): void;

    /** Ждать клика по фигуре. После первого клика вызовет onPick и сам выключится. */
    startPicking(onPick: (point: SurfacePoint) => void): void;

    /** Выключить режим выбора точки. */
    stopPicking(): void;
};

export function createViewer(container: HTMLElement): Viewer {
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x111111); //фон 0x111111 - чёрный
    scene.add(new THREE.AxesHelper(200));

    //1 - временное, настоящее ставится в ResizeObserver
    const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 1000);

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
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

    const uniforms = {
        uData: { value: null as THREE.Data3DTexture | null },
        uMask: { value: null as THREE.Data3DTexture | null }, // где есть тело (нужна для среза)
        uPalette: { value: makePaletteTexture() },
        uSize: { value: new THREE.Vector3(1, 1, 1) },
        uCut: { value: 1 }, //по y
    };

    const material = new THREE.ShaderMaterial({
        side: THREE.DoubleSide, // рисуем обе стороны граней, чтобы не зависеть от порядка вершин
        uniforms,
        vertexShader: /* glsl */ `
        uniform vec3 uSize;
        varying vec3 vCoord;
        void main() {
            // позиция точки на кубе (координата внутри текстуры (0..1))
            vCoord = position / uSize + 0.5;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
        `,
        fragmentShader: /* glsl */ `
        precision highp sampler3D;
        uniform sampler3D uData;
        uniform sampler2D uPalette;
        uniform float uCut;
        varying vec3 vCoord;

        void main() {
            if (uCut < 1.0 && vCoord.y > uCut) discard; // эта часть фигуры срезана

            float t = texture(uData, vCoord).r;  // температура 0..1 на шкале -100..1700
            vec3 color = texture(uPalette, vec2((t * 255.0 + 0.5) / 256.0, 0.5)).rgb;
            gl_FragColor = vec4(color, 1.0);
        }
        `,
    });

    const figure = new THREE.Mesh(new THREE.BufferGeometry(), material);
    scene.add(figure);

    // Плоскость среза
    const capMaterial = new THREE.ShaderMaterial({
        side: THREE.DoubleSide,
        uniforms,
        vertexShader: /* glsl */ `
        uniform vec3 uSize;
        uniform float uCut;
        varying vec3 vCoord;
        void main() {
            // x и z берём с плоскости, а высота в текстуре всегда равна срезу
            vCoord = vec3(position.x / uSize.x + 0.5, uCut, position.z / uSize.z + 0.5);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
        `,
        fragmentShader: /* glsl */ `
        precision highp sampler3D;
        uniform sampler3D uData;
        uniform sampler3D uMask;
        uniform sampler2D uPalette;
        varying vec3 vCoord;

        void main() {
            if (texture(uMask, vCoord).r < 0.5) discard; // в этой клетке среза тела нет

            float t = texture(uData, vCoord).r;
            vec3 color = texture(uPalette, vec2((t * 255.0 + 0.5) / 256.0, 0.5)).rgb;
            gl_FragColor = vec4(color, 1.0);
        }
        `,
    });

    const cap = new THREE.Mesh(new THREE.BufferGeometry(), capMaterial);
    cap.visible = false; // пока нет среза - плоскость не нужна
    scene.add(cap);

    const markerMaterials: Record<Marker['state'], THREE.MeshBasicMaterial> = {
        saved: new THREE.MeshBasicMaterial({ color: 0xbbbbbb, transparent: true, opacity: 0.5, depthWrite: false, side: THREE.DoubleSide }),
        selected: new THREE.MeshBasicMaterial({ color: 0xff8a3d, transparent: true, opacity: 0.8, depthWrite: false, side: THREE.DoubleSide }),
        preview: new THREE.MeshBasicMaterial({ color: 0x3ddcff, transparent: true, opacity: 0.7, depthWrite: false, side: THREE.DoubleSide }),
    };
    const markerGroup = new THREE.Group();
    scene.add(markerGroup);

    let cutFraction = 1;
    let gridSize = { x: 1, y: 1, z: 1 }; // размеры сетки в ячейках
    let solidMask: Uint8Array | null = null; // 1 = ячейка внутри фигуры

    function isSolid(x: number, y: number, z: number) {
        if (!solidMask) return false;
        const ix = Math.min(Math.max(Math.floor(x), 0), gridSize.x - 1);
        const iy = Math.min(Math.max(Math.floor(y), 0), gridSize.y - 1);
        const iz = Math.min(Math.max(Math.floor(z), 0), gridSize.z - 1);
        return solidMask[ix + gridSize.x * (iy + gridSize.y * iz)] === 1;
    }

    function placeCap() {
        cap.visible = cutFraction < 1;
        cap.position.set(gridSize.x / 2, cutFraction * gridSize.y, gridSize.z / 2);
    }

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let pickCallback: ((point: SurfacePoint) => void) | null = null;
    let downX = 0;
    let downY = 0;

    renderer.domElement.addEventListener('pointerdown', (event) => {
        downX = event.clientX;
        downY = event.clientY;
    });

    renderer.domElement.addEventListener('pointerup', (event) => {
        if (!pickCallback || event.button !== 0) return;
        // если мышь заметно сдвинули, это было вращение камеры, а не клик
        if (Math.hypot(event.clientX - downX, event.clientY - downY) > 5) return;

        const rect = renderer.domElement.getBoundingClientRect();
        pointer.set(
            ((event.clientX - rect.left) / rect.width) * 2 - 1,
            -((event.clientY - rect.top) / rect.height) * 2 + 1,
        );
        raycaster.setFromCamera(pointer, camera);

        // Что можно «ткнуть»
        const cutY = cutFraction * gridSize.y;
        const hit = raycaster
            .intersectObjects(cap.visible ? [figure, cap] : [figure])
            .find((h) =>
                h.object === figure ? h.point.y <= cutY + 1e-6 : isSolid(h.point.x, cutY, h.point.z),
            );
        if (!hit) return; // кликнули мимо фигуры: ждём дальше

        const callback = pickCallback;
        stopPicking();
        // фигура стоит так, что её «коробка» это 0..lengthX и т.д.,
        // поэтому мировые координаты совпадают с номерами ячеек
        const normal = hit.face?.normal.clone()
            .applyMatrix3(new THREE.Matrix3().getNormalMatrix(hit.object.matrixWorld))
            .normalize() ?? new THREE.Vector3(0, 1, 0);
        // Нормаль должна смотреть наружу, а не внутрь тела.
        if (normal.dot(raycaster.ray.direction) > 0) normal.negate();
        callback({
            x: hit.point.x, y: hit.point.y, z: hit.point.z,
            normal: { x: normal.x, y: normal.y, z: normal.z },
        });
    });

    function stopPicking() {
        pickCallback = null;
        renderer.domElement.style.cursor = '';
    }

    let texture: THREE.Data3DTexture | null = null;
    let maskTexture: THREE.Data3DTexture | null = null;
    let textureBytes: Uint8Array | null = null;
    let cameraPlaced = false;

    function animate() {
        requestAnimationFrame(animate);
        controls.update();
        renderer.render(scene, camera);
    }
    animate();

    return {
        showShape(shape, { lengthX, lengthY, lengthZ, bytes, mask }) {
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

            // маска: 1 -> 255, чтобы в шейдере «есть тело» читалось как 1.0
            maskTexture?.dispose();
            maskTexture = new THREE.Data3DTexture(
                mask.map((value) => (value ? 255 : 0)),
                lengthX,
                lengthY,
                lengthZ,
            );
            maskTexture.format = THREE.RedFormat;
            maskTexture.type = THREE.UnsignedByteType;
            maskTexture.minFilter = THREE.NearestFilter; // без размытия: в клетке тело или есть, или нет
            maskTexture.magFilter = THREE.NearestFilter;
            maskTexture.unpackAlignment = 1;
            maskTexture.needsUpdate = true;
            uniforms.uMask.value = maskTexture;

            gridSize = { x: lengthX, y: lengthY, z: lengthZ };
            solidMask = mask;

            cap.geometry.dispose();
            cap.geometry = new THREE.PlaneGeometry(lengthX, lengthZ).rotateX(-Math.PI / 2); // горизонтальная
            placeCap();

            figure.geometry.dispose();
            figure.geometry = makeGeometry(shape, lengthX, lengthY, lengthZ);
            figure.position.set(lengthX / 2, lengthY / 2, lengthZ / 2);
            controls.target.set(lengthX / 2, lengthY / 2, lengthZ / 2);

            if (!cameraPlaced) { //чтоб не "скакала" камера
                const size = Math.max(lengthX, lengthY, lengthZ);
                camera.position.set(size * 2, size * 1.7, size * 2);
                cameraPlaced = true;
            }
        },

        updateTemperatures(bytes) {
            if (!texture || !textureBytes) {
                throw new Error('updateTemperatures: сначала нужно вызвать showShape');
            }
            if (bytes.length !== textureBytes.length) {
                throw new Error('updateTemperatures: размер данных не совпадает с размером сетки');
            }
            textureBytes.set(bytes);
            texture.needsUpdate = true;
        },

        setMarkers(markers) {
            // Удаляем предыдущие геометрии маркеров, чтобы не копить GPU-ресурсы.
            for (const child of [...markerGroup.children]) {
                const mesh = child as THREE.Mesh;
                mesh.geometry.dispose();
            }
            markerGroup.clear();
            figure.updateMatrixWorld(true);

            for (const marker of markers) {
                const center = new THREE.Vector3(marker.position.x, marker.position.y, marker.position.z);
                const normal = marker.position.normal
                    ? new THREE.Vector3(marker.position.normal.x, marker.position.normal.y, marker.position.normal.z).normalize()
                    : new THREE.Vector3(0, 1, 0);
                const helper = Math.abs(normal.y) < 0.9
                    ? new THREE.Vector3(0, 1, 0)
                    : new THREE.Vector3(1, 0, 0);
                const tangentU = new THREE.Vector3().crossVectors(normal, helper).normalize();
                const tangentV = new THREE.Vector3().crossVectors(normal, tangentU).normalize();
                const radius = Math.max(0.25, marker.radius);
                const segments = 48;
                const lift = 0.025;
                const vertices: number[] = [
                    center.x + normal.x * lift,
                    center.y + normal.y * lift,
                    center.z + normal.z * lift,
                ];
                const surfaceRay = new THREE.Raycaster();
                const rayDistance = Math.max(2, radius * 2);

                // Каждую точку края проецируем обратно на реальную поверхность фигуры.
                // Поэтому пятно повторяет кривизну шара и наклон граней, а не лежит в плоскости XZ.
                for (let i = 0; i < segments; i++) {
                    const angle = (i / segments) * Math.PI * 2;
                    const offset = tangentU.clone().multiplyScalar(Math.cos(angle) * radius)
                        .addScaledVector(tangentV, Math.sin(angle) * radius);
                    const sample = center.clone().add(offset);
                    const rayOrigin = sample.clone().addScaledVector(normal, rayDistance);
                    surfaceRay.set(rayOrigin, normal.clone().negate());
                    const surfaceHit = surfaceRay.intersectObject(figure, false)[0];
                    const point = surfaceHit?.point ?? sample;
                    const lifted = point.clone().addScaledVector(normal, lift);
                    vertices.push(lifted.x, lifted.y, lifted.z);
                }

                const indices: number[] = [];
                for (let i = 0; i < segments; i++) {
                    const current = i + 1;
                    const next = ((i + 1) % segments) + 1;
                    indices.push(0, current, next);
                }
                const geometry = new THREE.BufferGeometry();
                geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
                geometry.setIndex(indices);
                geometry.computeVertexNormals();
                const mesh = new THREE.Mesh(geometry, markerMaterials[marker.state]);
                markerGroup.add(mesh);
            }
        },

        setCut(fraction) {
            cutFraction = Math.min(Math.max(fraction, 0), 1);
            uniforms.uCut.value = cutFraction;
            placeCap();
        },

        startPicking(onPick) {
            pickCallback = onPick;
            renderer.domElement.style.cursor = 'crosshair';
        },

        stopPicking,
    };
}