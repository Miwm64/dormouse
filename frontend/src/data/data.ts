import { makeMask, type Shape } from './shapes';

export const T_MIN = -100; // °C: всё холоднее показывается как -100
export const T_MAX = 1700; // °C: всё горячее показывается как 1700
export const KELVIN = 273.15;

// ---------- Типы ----------
// На фронте: температура в °C, координаты и размеры в ячейках сетки
// (1 ячейка = 1 единица 3D-сцены).
// Для Go переводим: метры = ячейки * cellSize, кельвины = °C + 273.15.

export type Point3D = { x: number; y: number; z: number };

export type HeatPointParams = {
    name?: string;
    color: string;
    temperature: number; // °C
    duration: number;    // секунды
    radius: number;      // в ячейках
    position: Point3D;   // на поверхности фигуры или на срезе
};

export type HeatPoint = HeatPointParams & { id: number; name: string; startedAt: number };

export type HeatPointDraft = Omit<HeatPointParams, 'position'> & { position: Point3D | null };


export const MATERIALS = [
    ['aluminum', 'Алюминий'], ['copper', 'Медь'], ['iron', 'Железо'],
    ['nickel', 'Никель'], ['platinum', 'Платина'], ['gold', 'Золото'],
    ['silver', 'Серебро'], ['lead', 'Свинец'], ['magnesium', 'Магний'],
    ['zinc', 'Цинк'], ['glass', 'Стекло'], ['concrete', 'Бетон'], ['granite', 'Гранит'],
    ['wood', 'Дерево'], ['plastic', 'Пластмасса'],
] as const;
export type MaterialId = (typeof MATERIALS)[number][0];

export const ENVIRONMENTS = [['air', 'Воздух'], ['vacuum', 'Вакуум']] as const;
export type EnvironmentId = (typeof ENVIRONMENTS)[number][0];

export type PhysicsSettings = {
    materialId: MaterialId;
    environmentId: EnvironmentId;
    initialCelsius: number;
    ambientCelsius: number;
};

export type GridData = {
    lengthX: number;
    lengthY: number;
    lengthZ: number;
    bytes: Uint8Array; // температуры как числа 0..255
};

export type StepResult = {
    bytes: Uint8Array;
    simulationTime: number; // секунды
    failure: SimulatorFailureEvent | null;
};

export const GRID = { lengthX: 20, lengthY: 20, lengthZ: 20, cellSize: 0.01 };
export const MAX_HEAT_POINTS = 30;

function unwrap<T>(response: SimulatorResponse<T>): T;
function unwrap<T>(response: SimulatorResponse<T>): T | undefined {
    if (response.ok === false) throw new Error(response.error);
    return 'data' in response ? response.data : undefined;
}

function toMeters(point: Point3D): SimulatorPoint3D {
    return {
        x: point.x * GRID.cellSize,
        y: point.y * GRID.cellSize,
        z: point.z * GRID.cellSize,
    };
}

export function coordinates(point: Point3D): string {
    return [point.x, point.y, point.z].map(v => (v * 100).toFixed(1)).join('; ') + ' см';
}

export function sceneCoordinates(point: Point3D): string {
    return coordinates(toMeters(point));
}

// Геометрия не меняется между шагами расчёта.
let mask: Uint8Array;

export function solidCellCount(): number {
    return mask.reduce((sum, cell) => sum + cell, 0);
}

let temperatures: number[];
const backendIds = new Map<number, number>();

// Переносим центры в относительных координатах. При смене разрешения
// сохраняем физический радиус, но источник не может быть меньше одной ячейки.
export function remapHeatPoints(points: HeatPoint[], shape: Shape, grid: SimulatorGridSpec) {
    if (!points.length) return [];
    const { lengthX, lengthY, lengthZ } = grid;
    const scale = Math.max(lengthX, lengthY, lengthZ) / Math.max(GRID.lengthX, GRID.lengthY, GRID.lengthZ);
    const nextMask = makeMask(shape, lengthX, lengthY, lengthZ);
    const delta = (n: number, center: number) => (n + 0.5) * grid.cellSize - center * grid.cellSize;
    return points.map(point => ({
        ...point,
        radius: Math.max(1, point.radius * scale),
        position: {
            x: point.position.x / GRID.lengthX * lengthX,
            y: point.position.y / GRID.lengthY * lengthY,
            z: point.position.z / GRID.lengthZ * lengthZ,
        },
    })).filter(({ position, radius }) => {
        // У острой вершины новая сетка может не содержать ячеек в зоне нагрева.
        return nextMask.some((solid, i) => {
            if (!solid) return false;
            const x = i % lengthX;
            const y = Math.floor(i / lengthX) % lengthY;
            const z = Math.floor(i / (lengthX * lengthY));
            return delta(x, position.x) ** 2 + delta(y, position.y) ** 2 + delta(z, position.z) ** 2
                <= (radius * grid.cellSize) ** 2;
        });
    });
}

export function sendHeatPoint(point: HeatPoint): void {
    const id = unwrap(Simulator.addHeatPoint({
        position: toMeters(point.position),
        targetTemp: point.temperature + KELVIN,
        radius: point.radius * GRID.cellSize,
        duration: point.duration,
    }));
    backendIds.set(point.id, id);
}

export function remainingTime(point: HeatPoint, time: number): number {
    return Math.max(0, point.startedAt + point.duration - time);
}

export function removeHeatPoint(point: HeatPoint, time: number): void {
    const id = backendIds.get(point.id);
    // По окончании времени действия движок сам удаляет источник.
    if (id !== undefined && remainingTime(point, time) > 1e-9) {
        unwrap(Simulator.removeHeatPoint(id));
    }
    backendIds.delete(point.id);
}

export function getEducationReport(point: Point3D | null): SimulatorEducationReport {
    return unwrap(Simulator.getEducationReport(point ? toMeters(point) : undefined));
}

export function getTemperatureAt(position: Point3D): number | null {
    const result = unwrap(Simulator.getPoint(toMeters(position)));
    return result.ok ? result.temperature - KELVIN : null;
}

// Находит ближайшую к заданной точку внутри расчётной ячейки тела.
export function getNearestCellPointAt(position: Point3D): Point3D | null {
    if (!temperatures) return null;

    const { lengthX, lengthY, lengthZ } = GRID;
    const epsilon = 1e-3;

    let nearestDistance = Infinity;
    let result: Point3D | null = null;

    for (let z = 0; z < lengthZ; z++) {
        for (let y = 0; y < lengthY; y++) {
            for (let x = 0; x < lengthX; x++) {
                const index = x + lengthX * (y + lengthY * z);

                if (!mask[index]) continue;

                // Ближайшая точка внутри этой ячейки.
                const candidate = {
                    x: Math.max(x + epsilon, Math.min(position.x, x + 1 - epsilon)),
                    y: Math.max(y + epsilon, Math.min(position.y, y + 1 - epsilon)),
                    z: Math.max(z + epsilon, Math.min(position.z, z + 1 - epsilon)),
                };

                const distance =
                    (position.x - candidate.x) ** 2 +
                    (position.y - candidate.y) ** 2 +
                    (position.z - candidate.z) ** 2;

                if (distance < nearestDistance) {
                    nearestDistance = distance;
                    result = candidate;
                }
            }
        }
    }

    return result;
}

// Находит центр ближайшей ячейки тела с расчётной температурой.
export function getNearestCellAt(position: Point3D): Point3D | null {
    if (!temperatures) return null;

    const { lengthX, lengthY, lengthZ } = GRID;

    let nearest = Infinity;
    let result: Point3D | null = null;

    for (let z = 0; z < lengthZ; z++) {
        for (let y = 0; y < lengthY; y++) {
            for (let x = 0; x < lengthX; x++) {
                const index = x + lengthX * (y + lengthY * z);

                if (!mask[index]) continue;

                const center = {
                    x: x + 0.5,
                    y: y + 0.5,
                    z: z + 0.5,
                };

                const distance =
                    (position.x - center.x) ** 2 +
                    (position.y - center.y) ** 2 +
                    (position.z - center.z) ** 2;

                if (distance < nearest) {
                    nearest = distance;
                    result = center;
                }
            }
        }
    }

    return result;
}

// Для наведения достаточно ближайшего центра тела из последнего снимка.
export function estimateTemperatureAt({ x, y, z }: Point3D): number | null {
    const { lengthX, lengthY, lengthZ } = GRID;
    let nearest = Infinity;
    let result = null;
    for (let k = Math.max(0, Math.floor(z - 0.5)); k < Math.min(z + 0.5, lengthZ); k++) {
        for (let j = Math.max(0, Math.floor(y - 0.5)); j < Math.min(y + 0.5, lengthY); j++) {
            for (let i = Math.max(0, Math.floor(x - 0.5)); i < Math.min(x + 0.5, lengthX); i++) {
                const index = i + lengthX * (j + lengthY * k);
                if (!mask[index]) continue;
                const d = (x - i - 0.5) ** 2 + (y - j - 0.5) ** 2 + (z - k - 0.5) ** 2;
                if (d < nearest) {
                    nearest = d;
                    result = temperatures[index] - KELVIN;
                }
            }
        }
    }
    return result;
}

// ---------- Температуры -> байты для текстуры ----------

// Клетки вне фигуры хранят температуру среды, а поверхность проходит по границе.
// Чтобы цвет на краю не смешивался с воздухом, заполняем пустые клетки у границы
// значениями ближайших клеток тела. Далёкие клетки не видны, их не трогаем.
function fillOutside(
    bytes: Uint8Array,
    mask: Uint8Array,
    layers = 2, // на сколько клеток от границы заполняем
): void {
    const { lengthX, lengthY, lengthZ } = GRID;
    const known = Uint8Array.from(mask); // 1 = значение клетки можно использовать

    for (let layer = 0; layer < layers; layer++) {
        const filled: number[] = [];

        for (let z = 0; z < lengthZ; z++) {
            for (let y = 0; y < lengthY; y++) {
                for (let x = 0; x < lengthX; x++) {
                    const i = x + lengthX * (y + lengthY * z);
                    if (known[i]) continue;

                    // среднее по соседним клеткам (до 26 штук вокруг), у которых значение есть
                    let sum = 0;
                    let count = 0;
                    for (let dz = -1; dz <= 1; dz++) {
                        for (let dy = -1; dy <= 1; dy++) {
                            for (let dx = -1; dx <= 1; dx++) {
                                const nx = x + dx;
                                const ny = y + dy;
                                const nz = z + dz;
                                if (nx < 0 || ny < 0 || nz < 0 || nx >= lengthX || ny >= lengthY || nz >= lengthZ) continue;
                                const j = nx + lengthX * (ny + lengthY * nz);
                                if (known[j]) {
                                    sum += bytes[j];
                                    count++;
                                }
                            }
                        }
                    }

                    if (count > 0) {
                        bytes[i] = Math.round(sum / count);
                        filled.push(i);
                    }
                }
            }
        }

        // клетки этого слоя становятся «известными» только после прохода,
        // иначе результат зависел бы от порядка обхода
        for (const i of filled) known[i] = 1;
    }
}

// Кельвины -> 0..255 по фиксированной шкале T_MIN..T_MAX
function toBytes(kelvins: number[], mask: Uint8Array): Uint8Array {
    if (kelvins.length !== mask.length) {
        throw new Error('Размер маски не совпадает с размером данных от бека');
    }

    const bytes = new Uint8Array(kelvins.length);
    for (let i = 0; i < kelvins.length; i++) {
        const celsius = kelvins[i] - KELVIN;
        const t = (celsius - T_MIN) / (T_MAX - T_MIN); // 0..1
        bytes[i] = Math.round(Math.min(1, Math.max(0, t)) * 255);
    }

    fillOutside(bytes, mask);
    return bytes;
}

// ---------- Что вызывает остальной код ----------

// Собирает сцену заново и возвращает начальные температуры
function readTemperatures(): Uint8Array {
    temperatures = unwrap(Simulator.getGridView()).data;
    return toBytes(temperatures, mask);
}

export function getData(shape: Shape, points: HeatPoint[], physics: PhysicsSettings): GridData {
    if (unwrap(Simulator.getState()) === 2) unwrap(Simulator.reset());
    mask = makeMask(shape, GRID.lengthX, GRID.lengthY, GRID.lengthZ);
    unwrap(Simulator.init({ grid: GRID, solidMask: Array.from(mask) }));
    unwrap(Simulator.setPhysicsParams({
        materialId: physics.materialId,
        environmentId: physics.environmentId,
        initialTemp: physics.initialCelsius + KELVIN,
        ambientTemp: physics.ambientCelsius + KELVIN,
    }));

    backendIds.clear();
    for (const point of points) {
        point.startedAt = 0;
        sendHeatPoint(point);
    }
    return { ...GRID, bytes: readTemperatures() };
}

export function describeFailure(failure: SimulatorFailureEvent): string {
    const material = MATERIALS.find(([id]) => id === failure.materialId)?.[1] ?? failure.materialId;
    const celsius = (failure.temperature - KELVIN).toFixed(1);
    return `${material}, ${celsius} °C на ${failure.time.toFixed(2)} с\n` +
        `Координаты: ${coordinates(failure.position)}\nДля повторного запуска сбросьте расчёт.`;
}

export function stepSimulation(seconds: number): StepResult {
    const failure = unwrap(Simulator.simulateNext(seconds));
    return {
        bytes: readTemperatures(),
        simulationTime: unwrap(Simulator.getTime()),
        failure,
    };
}
