/** При ошибке мост возвращает строку error. У успешных команд поле data отсутствует. */
type SimulatorResponse<T = void> =
    | ([T] extends [void] ? { ok: true } : { ok: true; data: T })
    | { ok: false; error: string };

type SimulatorMaterialId =
    | 'aluminum' | 'copper' | 'iron' | 'nickel' | 'platinum'
    | 'gold' | 'silver' | 'lead' | 'magnesium' | 'zinc'
    | 'glass' | 'concrete' | 'granite' | 'wood' | 'plastic';

type SimulatorEnvironmentId = 'air' | 'vacuum';

/** 0 — Uninitialized, 1 — Ready, 2 — Running, 3 — MaterialFailed. */
type SimulatorState = 0 | 1 | 2 | 3;

/** Мировые координаты в метрах от начала сетки. */
interface SimulatorPoint3D {
    x: number;
    y: number;
    z: number;
}

/** Размеры сетки в ячейках (целые положительные числа). */
interface SimulatorGridSpec {
    lengthX: number;
    lengthY: number;
    lengthZ: number;
    /** Длина ребра ячейки в метрах, строго больше нуля. */
    cellSize: number;
}

interface SimulatorShapeData {
    grid: SimulatorGridSpec;
    /** JSON-массив байтов, по одному на ячейку. 0 — среда, 1 — тело. */
    solidMask: number[];
}

interface SimulatorPhysicsParams {
    materialId: SimulatorMaterialId;
    environmentId: SimulatorEnvironmentId;
    /** Начальная температура тела, K. */
    initialTemp: number;
    /** Температура среды, K. */
    ambientTemp: number;
}

interface SimulatorHeatPoint {
    position: SimulatorPoint3D;
    /** Температура источника, K. */
    targetTemp: number;
    /** Радиус в метрах, как минимум cellSize. */
    radius: number;
    /** Длительность в секундах, строго больше нуля. */
    duration: number;
}

interface SimulatorFailureEvent {
    kind: 'melt' | 'destroy';
    materialId: SimulatorMaterialId;
    position: SimulatorPoint3D;
    /** Температура ячейки, K. */
    temperature: number;
    /** Модельное время события в секундах. */
    time: number;
}

interface SimulatorTemperatureField {
    /** Температуры в кельвинах, индекс X меняется первым, затем Y и Z. */
    data: number[];
    /** Go-мост кодирует байты выходной маски в Base64. */
    solidMask: string;
}

interface SimulatorGridView extends SimulatorTemperatureField {
    grid: SimulatorGridSpec;
}

interface SimulatorRenderSnapshot extends SimulatorTemperatureField {
    sourceGrid: SimulatorGridSpec;
    stride: number;
}

/** При отсутствии температуры внутренний ok равен false, даже если сам вызов успешен. */
type SimulatorPointReading =
    | { ok: true; temperature: number }
    | { ok: false; temperature: 0 };

interface SimulatorCellReport {
    center: SimulatorPoint3D;
    temperature: number;
    pointTemperature: number;
    exposedFaces: number;
    conductivity: number;
    diffusivity: number;
    hConvection: number;
    hRadiation: number;
    rayleigh: number | null;
    nusselt: number | null;
    /** Изменения за последний вызов simulateNext, К. */
    change: { conduction: number; convection: number; radiation: number; source: number };
}

interface SimulatorEducationReport {
    time: number;
    intervalStart: number;
    physics: SimulatorPhysicsParams;
    cellSize: number;
    solidCells: number;
    minTemp: number;
    meanTemp: number;
    maxTemp: number;
    cell: SimulatorCellReport | null;
}

/** Синхронный API, доступный после запуска Go-модуля WebAssembly. */
declare const Simulator: {
    init(shape: SimulatorShapeData): SimulatorResponse;
    setPhysicsParams(params: SimulatorPhysicsParams): SimulatorResponse;
    /** Возвращает ID источника, включая 0. */
    addHeatPoint(point: SimulatorHeatPoint): SimulatorResponse<number>;
    removeHeatPoint(id: number): SimulatorResponse;
    /** Шаг в секундах. Возвращает событие остановки или null. */
    simulateNext(seconds: number): SimulatorResponse<SimulatorFailureEvent | null>;
    reset(): SimulatorResponse;
    getState(): SimulatorResponse<SimulatorState>;
    /** Возвращает модельное время в секундах. */
    getTime(): SimulatorResponse<number>;
    getFailure(): SimulatorResponse<SimulatorFailureEvent | null>;
    getGridView(): SimulatorResponse<SimulatorGridView>;
    /** stride — целый положительный шаг выборки по каждой оси. */
    getRenderSnapshot(stride: number): SimulatorResponse<SimulatorRenderSnapshot>;
    getEducationReport(position?: SimulatorPoint3D): SimulatorResponse<SimulatorEducationReport>;
    getPoint(position: SimulatorPoint3D): SimulatorResponse<SimulatorPointReading>;
};
