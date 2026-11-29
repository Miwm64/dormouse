import { makeMask, type Shape } from './shapes';

export const T_MIN = -100; // °C: всё холоднее показывается как -100
export const T_MAX = 1700; // °C: всё горячее показывается как 1700
const KELVIN = 273.15;

// ---------- Точки нагрева (типы) ----------
// На фронте: температура в °C, координаты и размеры в ячейках сетки
// (1 ячейка = 1 единица 3D-сцены).
// Для Go переводим: метры = ячейки * cellSize, кельвины = °C + 273.15.

export type Point3D = { x: number; y: number; z: number };

export type HeatPointParams = {
    temperature: number; // °C
    radius: number;      // в ячейках
    position: Point3D;   // где «ткнули» на фигуре
};

export type HeatPoint = HeatPointParams & { id: number; name: string };

export type HeatPointDraft = Omit<HeatPointParams, 'position'> & { position: Point3D | null };

const USE_FAKE = true; // true = заглушка, false = настоящий бек (Simulator)

const GRID = { lengthX: 20, lengthY: 20, lengthZ: 20, cellSize: 0.01 };

const MATERIAL = 'aluminum'; // материал тела
const ENVIRONMENT = 'air';   // среда: 'air' или 'vacuum'
const HEAT_DURATION = 60;    // сколько секунд действует точка нагрева


type BackendResponse = { ok: boolean; data?: any; error?: string };

type BackendGridView = {
    grid: { lengthX: number; lengthY: number; lengthZ: number; cellSize: number };
    data: number[];          // температуры в кельвинах
    solidMask: string | null;
};

// Проверяет ответ бека
function unwrap(response: BackendResponse) {
    if (!response.ok) throw new Error(response.error);
    return response.data;
}

export function whenBackendReady(): Promise<void> {
    if (USE_FAKE) return Promise.resolve();

    return new Promise((resolve, reject) => {
        const startedAt = Date.now();
        const timer = setInterval(() => {
            if (typeof Simulator !== 'undefined') {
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

export function sendHeatPoint(point: HeatPoint): void {
    if (USE_FAKE) return;

    const backendId: number = unwrap(
        Simulator.addHeatPoint({
            position: {
                x: point.position.x * GRID.cellSize,
                y: point.position.y * GRID.cellSize,
                z: point.position.z * GRID.cellSize,
            },
            targetTemp: point.temperature + KELVIN,
            radius: point.radius * GRID.cellSize,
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

    unwrap(Simulator.removeHeatPoint(backendId));
    backendIds.delete(pointId);
}

//заглушка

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
function fakeGridView(mask: Uint8Array, ambientCelsius: number): GridView {
    const { lengthX, lengthY, lengthZ } = GRID;
    const { hotCelsius, spread } = FAKE;
    const hot = {
        x: FAKE.hot.x * lengthX,
        y: FAKE.hot.y * lengthY,
        z: FAKE.hot.z * lengthZ,
    };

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
                // тело сначала той же температуры, что и воздух
                const celsius = ambientCelsius + (hotCelsius - ambientCelsius) * k;
                Data.push(celsius + KELVIN); // бек отдаёт кельвины
            }
        }
    }

    return { Grid: { LengthX: lengthX, LengthY: lengthY, LengthZ: lengthZ }, Data };
}

function loadGridView(mask: Uint8Array, ambientCelsius: number): GridView {
    if (USE_FAKE) return fakeGridView(mask, ambientCelsius);

    //init -> setPhysicsParams -> getGridView
    unwrap(Simulator.init({ grid: GRID, solidMask: Array.from(mask) }));

    unwrap(
        Simulator.setPhysicsParams({
            materialId: MATERIAL,
            environmentId: ENVIRONMENT,
            initialTemp: ambientCelsius + KELVIN, // тело сначала той же температуры, что воздух
            ambientTemp: ambientCelsius + KELVIN,
        }),
    );

    const view: BackendGridView = unwrap(Simulator.getGridView());
    return {
        Grid: {
            LengthX: view.grid.lengthX,
            LengthY: view.grid.lengthY,
            LengthZ: view.grid.lengthZ,
        },
        Data: view.data,
    };
}

//конец заглушки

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

export function getData(shape: Shape, ambientCelsius: number): GridData {
    const mask = makeMask(shape, GRID.lengthX, GRID.lengthY, GRID.lengthZ);

    const { Grid, Data } = loadGridView(mask, ambientCelsius);
    const lengthX = Grid.LengthX;
    const lengthY = Grid.LengthY;
    const lengthZ = Grid.LengthZ;

    if (Data.length !== lengthX * lengthY * lengthZ) {
        throw new Error('Размер массива не совпадает с размерами сетки');
    }
    if (mask.length !== Data.length) {
        throw new Error('Размер маски не совпадает с размером данных от бека');
    }

    // Кельвины -> 0..255 по фиксированной шкале
    const bytes = new Uint8Array(Data.length);
    for (let i = 0; i < Data.length; i++) {
        const celsius = Data[i] - KELVIN;
        const t = (celsius - T_MIN) / (T_MAX - T_MIN); // 0..1
        bytes[i] = Math.round(Math.min(1, Math.max(0, t)) * 255);
    }

    fillOutside(bytes, mask, lengthX, lengthY, lengthZ);

    return { lengthX, lengthY, lengthZ, bytes, mask };
}