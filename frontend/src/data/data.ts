import { makeMask, type Shape } from './shapes';

export const T_MIN = -100; // °C: всё холоднее показывается как -100
export const T_MAX = 1700; // °C: всё горячее показывается как 1700
const KELVIN = 273.15;

// ---------- Точки нагрева (типы) ----------
// На фронте: температура в °C, координаты и размеры в ячейках сетки
// (1 ячейка = 1 единица 3D-сцены).
// Для Go переводим: метры = ячейки * cellSize, кельвины = °C + 273.15.

export type Point3D = { x: number; y: number; z: number };
export type SurfacePoint = Point3D & { normal?: Point3D };

export type HeatPointParams = {
    temperature: number; // °C
    radius: number;      // в ячейках
    position: SurfacePoint; // точка на поверхности и её нормаль
};

export type HeatPoint = HeatPointParams & { id: number; name: string };

export type HeatPointDraft = Omit<HeatPointParams, 'position'> & { position: SurfacePoint | null };

export type MaterialId = 'aluminum' | 'copper' | 'iron' | 'nickel' | 'platinum' | 'gold' | 'silver' | 'lead' | 'magnesium' | 'zinc' | 'glass' | 'concrete' | 'granite';
export type EnvironmentId = 'air' | 'vacuum';
export type PhysicsSettings = { materialId: MaterialId; environmentId: EnvironmentId };
export const DEFAULT_PHYSICS: PhysicsSettings = { materialId: 'aluminum', environmentId: 'air' };

const USE_FAKE = false; // true = заглушка, false = настоящий бек (Simulator)

const GRID = { lengthX: 20, lengthY: 20, lengthZ: 20, cellSize: 0.01 };

const HEAT_DURATION = 60;    // сколько секунд действует точка нагрева
const CHECK_STEP_SEC = 1;    // шаг моделирования при нажатии «Проверить»

const SIM_STATE = {
    Uninitialized: 0,
    Ready: 1,
    Running: 2,
    MaterialFailed: 3,
} as const;

type BackendResponse = { ok: boolean; data?: any; error?: string };

type BackendGridView = {
    grid: { lengthX: number; lengthY: number; lengthZ: number; cellSize: number };
    data: number[];          // температуры в кельвинах
    solidMask: string | null;
};

// Проверяет ответ бека
function unwrap(response: BackendResponse) {
    if (!response || !response.ok) throw new Error(response?.error ?? 'Ошибка ответа бэка');
    return response.data;
}

export function whenBackendReady(): Promise<void> {
    if (USE_FAKE) return Promise.resolve();

    return new Promise((resolve, reject) => {
        const startedAt = Date.now();
        const timer = setInterval(() => {
            if (typeof (globalThis as any).Simulator !== 'undefined') {
                clearInterval(timer);
                resolve();
            } else if (Date.now() - startedAt > 15000) {
                clearInterval(timer);
                reject(new Error('Симулятор (wasm) не загрузился за 15 секунд'));
            }
        }, 50);
    });
}

const backendIds = new Map<number, number>();
let backendInitialized = false;
let backendRunning = false;
let currentMaskKey: string | null = null;
let fakeSimTime = 0;
let simulationTime = 0;

export function clearBackendHeatPoints(): void {
    backendIds.clear();
}

export function resetSimulationState(): void {
    backendInitialized = false;
    backendRunning = false;
    fakeSimTime = 0;
    clearBackendHeatPoints();

    if (!USE_FAKE && typeof (globalThis as any).Simulator !== 'undefined') {
        const Sim = (globalThis as any).Simulator;
        const state: number = unwrap(Sim.getState());
        if (state !== SIM_STATE.Uninitialized) {
            unwrap(Sim.reset());
        }
    }

    backendInitialized = false;
    backendRunning = false;
    currentMaskKey = null;
}

export function sendHeatPoint(point: HeatPoint): void {
    if (USE_FAKE || !backendInitialized) return;
    if (backendIds.has(point.id)) return;

    const Sim = (globalThis as any).Simulator;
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

// Убирает точку нагрева из бека.
export function removeHeatPoint(pointId: number): void {
    if (USE_FAKE) return;

    const backendId = backendIds.get(pointId);
    if (backendId === undefined) return; // в бек эту точку не отправляли

    const Sim = (globalThis as any).Simulator;
    unwrap(Sim.removeHeatPoint(backendId));
    backendIds.delete(pointId);
}

// заглушка

const FAKE = {
    hotCelsius: 900,      // температура источника, °C
    hot: { x: 0.5, y: 0.1, z: 0.5 }, // источник в долях коробки (0..1): здесь низ по центру
    spread: 6,            // как далеко расходится тепло (в ячейках): больше = шире
};

type GridView = {
    Grid: { LengthX: number; LengthY: number; LengthZ: number };
    Data: number[]; // температуры в кельвинах
};

// Делает массив так же, как его вернул бы бек
function fakeGridView(mask: Uint8Array, ambientCelsius: number, extraPoints: HeatPoint[] = []): GridView {
    const { lengthX, lengthY, lengthZ } = GRID;
    const { hotCelsius, spread } = FAKE;
    const hot = {
        x: FAKE.hot.x * lengthX,
        y: FAKE.hot.y * lengthY,
        z: FAKE.hot.z * lengthZ,
    };

    const progress = Math.min(1, fakeSimTime / 5);

    const Data: number[] = [];
    for (let z = 0; z < lengthZ; z++) {
        for (let y = 0; y < lengthY; y++) {
            for (let x = 0; x < lengthX; x++) {
                if (!mask[Data.length]) {
                    // клетка вне фигуры: температура среды
                    Data.push(ambientCelsius + KELVIN);
                    continue;
                }
                const distance = Math.hypot(x + 0.5 - hot.x, y + 0.5 - hot.y, z + 0.5 - hot.z);
                const k = Math.exp(-distance / spread); // 1 у источника, дальше плавно падает к 0
                let celsius = ambientCelsius + (hotCelsius - ambientCelsius) * k;

                // во время симуляции на заглушке добавляем прогрев от сохранённых точек
                for (const pt of extraPoints) {
                    const d = Math.hypot(x + 0.5 - pt.position.x, y + 0.5 - pt.position.y, z + 0.5 - pt.position.z);
                    const r = Math.max(0.5, pt.radius * (1 + progress));
                    if (d <= r) {
                        const influence = (1 - d / r) * progress;
                        celsius = Math.max(celsius, ambientCelsius + (pt.temperature - ambientCelsius) * influence);
                    }
                }

                Data.push(celsius + KELVIN); // бек отдаёт кельвины
            }
        }
    }

    return { Grid: { LengthX: lengthX, LengthY: lengthY, LengthZ: lengthZ }, Data };
}

function getMaskKey(mask: Uint8Array): string {
    return `${GRID.lengthX}x${GRID.lengthY}x${GRID.lengthZ}:${mask.join(',')}`;
}

function initBackendScene(mask: Uint8Array, ambientCelsius: number, points: HeatPoint[] = [], physics: PhysicsSettings = DEFAULT_PHYSICS): GridView {
    const Sim = (globalThis as any).Simulator;

    // Перед повторной настройкой выводим движок из Running.
    if (backendRunning) {
        unwrap(Sim.reset());
        backendRunning = false;
    }

    // Всегда создаём чистую сцену: init заменяет геометрию и не оставляет
    // старые источники тепла от предыдущей конфигурации.
    clearBackendHeatPoints();
    unwrap(Sim.init({ grid: GRID, solidMask: Array.from(mask) }));

    currentMaskKey = getMaskKey(mask);
    simulationTime = 0;
    unwrap(
        Sim.setPhysicsParams({
            materialId: physics.materialId,
            environmentId: physics.environmentId,
            initialTemp: ambientCelsius + KELVIN,
            ambientTemp: ambientCelsius + KELVIN,
        }),
    );

    backendInitialized = true;
    backendRunning = false;

    // Все сохранённые точки активны; выделение в интерфейсе на это не влияет.
    for (const point of points) {
        sendHeatPoint(point);
    }

    const view: BackendGridView = unwrap(Sim.getGridView());
    return {
        Grid: {
            LengthX: view.grid.lengthX,
            LengthY: view.grid.lengthY,
            LengthZ: view.grid.lengthZ,
        },
        Data: view.data,
    };
}

function loadGridView(mask: Uint8Array, ambientCelsius: number, points: HeatPoint[] = [], physics: PhysicsSettings = DEFAULT_PHYSICS): GridView {
    fakeSimTime = 0;
    simulationTime = 0;
    if (USE_FAKE) {
    resetSimulationState();
        return fakeGridView(mask, ambientCelsius, points);
    }
    return initBackendScene(mask, ambientCelsius, points, physics);
}

// конец заглушки

export type GridData = {
    lengthX: number;
    lengthY: number;
    lengthZ: number;
    bytes: Uint8Array; // температуры как числа 0..255
    mask: Uint8Array;  // 1 = ячейка внутри фигуры
};

// для показа заполняем пустые клетки у границы значениями ближайших клеток тела.
// Клетки далеко от фигуры всё равно не видны, их трогать не нужно.
function fillOutside(
    bytes: Uint8Array,
    mask: Uint8Array,
    lengthX: number,
    lengthY: number,
    lengthZ: number,
    layers = 2, // на сколько клеток от границы заполняем
): void {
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

function kelvinArrayToBytes(
    kelvins: number[],
    mask: Uint8Array,
    lengthX: number,
    lengthY: number,
    lengthZ: number,
): Uint8Array {
    if (kelvins.length !== lengthX * lengthY * lengthZ) {
        throw new Error('Размер массива не совпадает с размерами сетки');
    }
    if (mask.length !== kelvins.length) {
        throw new Error('Размер маски не совпадает с размером данных от бека');
    }

    const bytes = new Uint8Array(kelvins.length);
    for (let i = 0; i < kelvins.length; i++) {
        const celsius = kelvins[i] - KELVIN;
        const t = (celsius - T_MIN) / (T_MAX - T_MIN); // 0..1
        bytes[i] = Math.round(Math.min(1, Math.max(0, t)) * 255);
    }

    fillOutside(bytes, mask, lengthX, lengthY, lengthZ);
    return bytes;
}

// Исходное отображение фигуры без обращения к бэку (нужно, в частности, после разрушения).
function getDefaultGridView(mask: Uint8Array, ambientCelsius: number): GridView {
    const { lengthX, lengthY, lengthZ } = GRID;
    const temperature = ambientCelsius + KELVIN;
    return {
        Grid: { LengthX: lengthX, LengthY: lengthY, LengthZ: lengthZ },
        Data: Array(lengthX * lengthY * lengthZ).fill(temperature),
    };
}

export function getData(shape: Shape, ambientCelsius: number, points: HeatPoint[] = [], physics: PhysicsSettings = DEFAULT_PHYSICS): GridData {
    const mask = makeMask(shape, GRID.lengthX, GRID.lengthY, GRID.lengthZ);

    const { Grid, Data } = loadGridView(mask, ambientCelsius, points, physics);
    const lengthX = Grid.LengthX;
    const lengthY = Grid.LengthY;
    const lengthZ = Grid.LengthZ;

    const bytes = kelvinArrayToBytes(Data, mask, lengthX, lengthY, lengthZ);

    return { lengthX, lengthY, lengthZ, bytes, mask };
}

export type CheckResult = {
    bytes: Uint8Array;
    message: string;
    destroyed?: boolean;
    simulationTime: number;
};

// Отправляет параметры и точки в бэк, делает шаг расчёта и возвращает обновлённые байты температур
export function checkSimulation(
    shape: Shape,
    ambientCelsius: number,
    points: HeatPoint[],
    physics: PhysicsSettings = DEFAULT_PHYSICS,
): CheckResult {
    const mask = makeMask(shape, GRID.lengthX, GRID.lengthY, GRID.lengthZ);

    if (USE_FAKE) {
        fakeSimTime += CHECK_STEP_SEC;
        simulationTime = fakeSimTime;
        const { Grid, Data } = fakeGridView(mask, ambientCelsius, points);
        const bytes = kelvinArrayToBytes(Data, mask, Grid.LengthX, Grid.LengthY, Grid.LengthZ);
        return {
            bytes,
            message: `Заглушка проверена (точек: ${points.length}, воздух: ${ambientCelsius} °C)`,
            simulationTime,
        };
    }

    initBackendScene(mask, ambientCelsius, points, physics);
    const Sim = (globalThis as any).Simulator;
    const failure = unwrap(Sim.simulateNext(CHECK_STEP_SEC));
    simulationTime = failure ? failure.time : Number(unwrap(Sim.getTime()));

    if (failure) {
        backendInitialized = false;
        backendRunning = false;
        currentMaskKey = null;
        clearBackendHeatPoints();
        const { Grid, Data } = getDefaultGridView(mask, ambientCelsius);
        return {
            bytes: kelvinArrayToBytes(Data, mask, Grid.LengthX, Grid.LengthY, Grid.LengthZ),
            message: `Фигура разрушена: ${failure.materialId}, ${(failure.temperature - KELVIN).toFixed(1)} °C на ${failure.time.toFixed(2)} с`,
            destroyed: true,
            simulationTime,
        };
    }

    backendRunning = true;
    const view: BackendGridView = unwrap(Sim.getGridView());
    const bytes = kelvinArrayToBytes(
        view.data,
        mask,
        view.grid.lengthX,
        view.grid.lengthY,
        view.grid.lengthZ,
    );

    return {
        bytes,
        message: `Проверка пройдена (шаг ${CHECK_STEP_SEC} с, точек: ${points.length})`,
        simulationTime,
    };
}

export type StepResult = {
    bytes: Uint8Array;
    stopped: boolean;
    message?: string;
    simulationTime: number;
};

// Один шаг симуляции (по умолчанию 0.1 с)
export function stepSimulation(
    shape: Shape,
    ambientCelsius: number,
    points: HeatPoint[],
    dtSeconds = 0.1,
    physics: PhysicsSettings = DEFAULT_PHYSICS,
): StepResult {
    const mask = makeMask(shape, GRID.lengthX, GRID.lengthY, GRID.lengthZ);

    if (USE_FAKE) {
        fakeSimTime += dtSeconds;
        simulationTime = fakeSimTime;
        const { Grid, Data } = fakeGridView(mask, ambientCelsius, points);
        const bytes = kelvinArrayToBytes(Data, mask, Grid.LengthX, Grid.LengthY, Grid.LengthZ);
        return { bytes, stopped: false, simulationTime };
    }

    const Sim = (globalThis as any).Simulator;
    if (!backendInitialized) {
        initBackendScene(mask, ambientCelsius, points, physics);
    }

    const failure = unwrap(Sim.simulateNext(dtSeconds));
    simulationTime = failure ? failure.time : Number(unwrap(Sim.getTime()));

    if (failure) {
        // После разрушения показываем исходную модель, а не последний снимок
        // состояния; следующий запуск заново выполнит init() и setPhysicsParams().
        backendInitialized = false;
        backendRunning = false;
        currentMaskKey = null;
        clearBackendHeatPoints();

        const { Grid, Data } = getDefaultGridView(mask, ambientCelsius);
        return {
            bytes: kelvinArrayToBytes(Data, mask, Grid.LengthX, Grid.LengthY, Grid.LengthZ),
            stopped: true,
            message: `Фигура разрушена: ${failure.materialId}, ${(failure.temperature - KELVIN).toFixed(1)} °C на ${failure.time.toFixed(2)} с`,
            simulationTime,
        };
    }

    backendRunning = true;
    const view: BackendGridView = unwrap(Sim.getGridView());
    
    const bytes = kelvinArrayToBytes(
        view.data,
        mask,
        view.grid.lengthX,
        view.grid.lengthY,
        view.grid.lengthZ,
    );

    return { bytes, stopped: false, simulationTime };
}