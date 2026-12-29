import { makeMask, type Shape } from './shapes';

export const T_MIN = -100; // °C: всё холоднее показывается как -100
export const T_MAX = 1700; // °C: всё горячее показывается как 1700
const KELVIN = 273.15;

// ---------- Типы ----------
// На фронте: температура в °C, координаты и размеры в ячейках сетки
// (1 ячейка = 1 единица 3D-сцены).
// Для Go переводим: метры = ячейки * cellSize, кельвины = °C + 273.15.

export type Point3D = { x: number; y: number; z: number };

export type HeatPointParams = {
    temperature: number; // °C
    radius: number;      // в ячейках
    position: Point3D;   // на поверхности фигуры или на срезе
};

export type HeatPoint = HeatPointParams & { id: number; name: string };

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

export type PhysicsSettings = { materialId: MaterialId; environmentId: EnvironmentId };

export type GridData = {
    lengthX: number;
    lengthY: number;
    lengthZ: number;
    bytes: Uint8Array; // температуры как числа 0..255
};

export type StepResult = {
    bytes: Uint8Array;
    simulationTime: number; // секунды
    destroyed: boolean;     // материал достиг предельной температуры
    message: string;        // при разрушении: что произошло
};


const GRID = { lengthX: 20, lengthY: 20, lengthZ: 20, cellSize: 0.01 };

// Точка нагрева работает, пока её не удалят: бек требует конечную длительность,
// поэтому ставим очень большую (сутки модельного времени)
const HEAT_DURATION = 86400;
const CHECK_STEP_SEC = 1; // на сколько секунд считаем при нажатии «Проверить»

// Сколько точек можно сохранить (в шейдере маркеров места чуть больше, см. shaders.ts)
export const MAX_HEAT_POINTS = 30;

// ---------- Бек ----------
type BackendResponse = { ok: boolean; data?: any; error?: string };

type BackendGridView = {
    data: number[]; // температуры в кельвинах
};

// Событие, которое возвращает simulateNext, когда материал достиг предела
type BackendFailure = {
    kind: 'melt' | 'destroy';
    materialId: string;
    temperature: number; // K
    time: number;        // с
};

// Объект Simulator из wasm: появляется после whenBackendReady()
let Sim: any;

// Проверяет ответ бека
function unwrap(response: BackendResponse) {
    if (!response || !response.ok) throw new Error(response?.error ?? 'Ошибка ответа бэка');
    return response.data;
}

// Объект Simulator появляется не сразу: сначала должен загрузиться wasm.
// Весь остальной код запускаем только после этого промиса.
export function whenBackendReady(): Promise<void> {
    return new Promise((resolve, reject) => {
        const startedAt = Date.now();
        const timer = setInterval(() => {
            const found = (globalThis as any).Simulator;
            if (found) {
                Sim = found;
                clearInterval(timer);
                resolve();
            } else if (Date.now() - startedAt > 15000) {
                clearInterval(timer);
                reject(new Error('Симулятор (wasm) не загрузился за 15 секунд'));
            }
        }, 50);
    });
}

// ---------- Сцена в беке ----------
const backendIds = new Map<number, number>(); // id точки на фронте -> id источника в беке
let backendInitialized = false; // сцена собрана: можно добавлять точки и считать шаги
let backendRunning = false;     // был хотя бы один шаг (бек в состоянии Running)

// Собирает сцену заново: форма, физика, точки нагрева
function buildScene(
    mask: Uint8Array,
    ambientCelsius: number,
    points: HeatPoint[],
    physics: PhysicsSettings,
) {
    // init в состоянии Running запрещён: сначала возвращаем бек в Ready
    if (backendRunning) {
            unwrap(Sim.reset());
        backendRunning = false;
    }

    // init и setPhysicsParams создают всё с нуля, в том числе убирают прежние точки
    backendIds.clear();
    unwrap(Sim.init({ grid: GRID, solidMask: Array.from(mask) }));
    unwrap(
        Sim.setPhysicsParams({
            materialId: physics.materialId,
            environmentId: physics.environmentId,
            initialTemp: ambientCelsius + KELVIN, // тело сначала той же температуры, что воздух
            ambientTemp: ambientCelsius + KELVIN,
        }),
    );
    backendInitialized = true;

    for (const point of points) sendHeatPoint(point);
}

// Добавляет точку нагрева в бек (можно и во время расчёта)
export function sendHeatPoint(point: HeatPoint): void {
    if (!backendInitialized || backendIds.has(point.id)) return;

    const backendId: number = unwrap(
        Sim.addHeatPoint({
            position: {
                x: point.position.x * GRID.cellSize,
                y: point.position.y * GRID.cellSize,
                z: point.position.z * GRID.cellSize,
            },
            targetTemp: point.temperature + KELVIN,
            radius: Math.max(GRID.cellSize, point.radius * GRID.cellSize),
            duration: HEAT_DURATION,
        }),
    );
    backendIds.set(point.id, backendId);
}

// Убирает точку нагрева из бека
export function removeHeatPoint(pointId: number): void {
    const backendId = backendIds.get(pointId);
    if (backendId === undefined) return; // в бек эту точку не отправляли

    // Ответ бека не проверяем: если точки там уже нет, это не ошибка,
    // а из списка на фронте её всё равно нужно убрать
    Sim.removeHeatPoint(backendId);
    backendIds.delete(pointId);
}

/**
 * Температура в точке сцены.
 * position — в ячееках
 * Возвращает °C или null, если точка вне сетки / сцена не готова.
 */
export function getTemperatureAt(position: Point3D): number | null {
    // Ячейки → метры
    const meters = {
        x: position.x * GRID.cellSize,
        y: position.y * GRID.cellSize,
        z: position.z * GRID.cellSize,
    };
    const result = unwrap(Sim.getPoint(meters)) as {
        ok: boolean;
        temperature: number; // K
    };

    // false = нет данных / вне сетки
    if (!result.ok) return null;

    return result.temperature - KELVIN; // K → °C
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
export function getData(
    shape: Shape,
    ambientCelsius: number,
    points: HeatPoint[],
    physics: PhysicsSettings,
): GridData {
    const mask = makeMask(shape, GRID.lengthX, GRID.lengthY, GRID.lengthZ);
    buildScene(mask, ambientCelsius, points, physics);

    const view: BackendGridView = unwrap(Sim.getGridView());
        return {
        lengthX: GRID.lengthX,
        lengthY: GRID.lengthY,
        lengthZ: GRID.lengthZ,
        bytes: toBytes(view.data, mask),
        };
    }

function describeFailure(failure: BackendFailure): string {
    const material = MATERIALS.find(([id]) => id === failure.materialId)?.[1] ?? failure.materialId;
    const what = failure.kind === 'melt' ? 'расплавилась' : 'разрушена';
    const celsius = (failure.temperature - KELVIN).toFixed(1);
    return `Фигура ${what}: ${material.toLowerCase()}, ${celsius} °C на ${failure.time.toFixed(2)} с`;
}

// Продвигает расчёт на seconds секунд и читает температуры
function advance(mask: Uint8Array, ambientCelsius: number, seconds: number): StepResult {
    // null = интервал пройден; объект = материал достиг предельной температуры
    const failure: BackendFailure | null = unwrap(Sim.simulateNext(seconds));

    if (failure) {
        // Бек остановился в состоянии MaterialFailed. Следующий запуск соберёт сцену
        // заново, а пока показываем фигуру в исходном виде (всё при температуре воздуха).
        backendInitialized = false;
        backendRunning = false;
        backendIds.clear();

        const cold = new Array<number>(mask.length).fill(ambientCelsius + KELVIN);
        return {
            bytes: toBytes(cold, mask),
            simulationTime: failure.time,
            destroyed: true,
            message: describeFailure(failure),
        };
    }

    backendRunning = true;
    const view: BackendGridView = unwrap(Sim.getGridView());
    return {
        bytes: toBytes(view.data, mask),
        simulationTime: Number(unwrap(Sim.getTime())),
        destroyed: false,
        message: '',
    };
}

// Один шаг симуляции. Если сцена не собрана (первый запуск или после разрушения),
// сначала собирает её.
export function stepSimulation(
    shape: Shape,
    ambientCelsius: number,
    points: HeatPoint[],
    seconds: number,
    physics: PhysicsSettings,
): StepResult {
    const mask = makeMask(shape, GRID.lengthX, GRID.lengthY, GRID.lengthZ);
    if (!backendInitialized) buildScene(mask, ambientCelsius, points, physics);

    return advance(mask, ambientCelsius, seconds);
}

// Кнопка «Проверить»: отправляет всё в бек заново и считает CHECK_STEP_SEC секунд
export function checkSimulation(
    shape: Shape,
    ambientCelsius: number,
    points: HeatPoint[],
    physics: PhysicsSettings,
): StepResult {
    const mask = makeMask(shape, GRID.lengthX, GRID.lengthY, GRID.lengthZ);
    buildScene(mask, ambientCelsius, points, physics);

    const result = advance(mask, ambientCelsius, CHECK_STEP_SEC);
    if (result.destroyed) return result;

        return {
        ...result,
        message: `Проверка пройдена (шаг ${CHECK_STEP_SEC} с, точек: ${points.length})`,
    };
}
