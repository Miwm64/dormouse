import '../style.css';
import { loadWasm } from './script';
import { createViewer, type Marker, type Viewer } from './viewer';
import { createEducationPanel } from './ui/education';
import { createPanel } from './ui/panel';
import { createPaletteLegend } from './ui/palette';
import {
    GRID,
    describeFailure,
    remainingTime,
    remapHeatPoints,
    getData,
    sendHeatPoint,
    removeHeatPoint,
    stepSimulation,
    MAX_HEAT_POINTS,
    type HeatPoint,
    type HeatPointDraft,
    type MaterialId,
    type EnvironmentId,
} from './data/data';
import { makeMask, type Shape } from './data/shapes';

const STEP_MS = 100;  // интервал обновления при обычной скорости
const STEP_SEC = 0.1; // на сколько секунд модели продвигаем за шаг

// start() вызывается только после загрузки бека
function start() {
    const heatPoints: HeatPoint[] = [];
    const selectedIds = new Set<number>(); // подсвеченные точки
    let nextId = 1;
    let showMarkers = true;
    let draft: HeatPointDraft | null = null;

    let currentShape: Shape = 'pyramid';
    const settings = {
        initialCelsius: 20,
        ambientCelsius: 20,
        materialId: 'aluminum' as MaterialId,
        environmentId: 'air' as EnvironmentId,
    };

    let simTimer: number | null = null;
    let viewer: Viewer | null = null;

    function showError(err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        panel.setCheckStatus(`Ошибка: ${message}`);
    }

    function pauseSimulation() {
        if (simTimer !== null) {
            window.clearTimeout(simTimer);
            simTimer = null;
        }
        panel.setRunning(false);
    }

    let time = 0;
    let speed = 1;

    function advance(seconds: number) {
        try {
            const result = stepSimulation(seconds);
            const elapsed = result.simulationTime - time;
            time = result.simulationTime;
            viewer!.updateTemperatures(result.bytes);
            panel.setStopwatch(time, elapsed);
            education.update();
            refreshMarkers();

            if (result.failure) {
                pauseSimulation();
                panel.closeDraft();
                panel.setFailed(true);
                panel.setHeatPoints(heatPoints, selectedIds);
                const message = describeFailure(result.failure);
                panel.setCheckStatus(message);
                panel.showDestructionWarning(message, result.failure.kind === 'melt');
            }
        } catch (err) {
            pauseSimulation();
            showError(err);
        }
    }

    function playSimulation(duration = Infinity, singleStep = false) {
        if (simTimer !== null) return;
        const until = time + duration;
        // WASM работает синхронно. Ограничиваем порцию расчёта и отдаём управление браузеру.
        // При уменьшении ячейки устойчивый шаг уменьшается пропорционально квадрату ребра.
        const initialLimit = Math.min(0.5, 0.5 * (GRID.cellSize / 0.01) ** 2);
        if (singleStep && initialLimit >= duration) {
            advance(duration);
            return;
        }
        panel.setRunning(true);
        panel.setCheckStatus(singleStep ? 'Выполняется шаг…' : '');
        let limit = initialLimit;
        function tick() {
            const start = performance.now();
            const seconds = Math.min(until - time, limit, singleStep ? STEP_SEC : STEP_MS * speed / 1000);
            advance(seconds);
            if (simTimer === null) return;
            if (until - time < 1e-9) {
                pauseSimulation();
                panel.setCheckStatus(singleStep ? '' : `Проверка завершена. Прошло ${duration} с.`);
                return;
            }
            const elapsed = Math.max(1, performance.now() - start);
            const target = Math.round(seconds * 30 / elapsed * 10000) / 10000;
            limit = Math.min(5, Math.max(Math.min(initialLimit, STEP_SEC), target));
            simTimer = window.setTimeout(tick, singleStep ? 0 : Math.max(0, seconds * 1000 / speed - elapsed));
        }
        simTimer = window.setTimeout(tick, singleStep ? 0 : STEP_MS);
    }

    const layout = document.createElement('div');
    layout.classList.add('layout');

    const viewport = document.createElement('div');
    viewport.classList.add('viewport');

    const panel = createPanel({
        onGeometryChange: (shape, grid) => {
            const { lengthX, lengthY, lengthZ } = grid;
            if (Math.max(lengthX, lengthY, lengthZ) > viewer!.maxTextureSize) {
                panel.showWarning(`WebGL поддерживает на этом устройстве до ${viewer!.maxTextureSize} ячеек по одной оси.`);
                return false;
            }

            const bytesPerCell = (2 * (1 + 4) + 3) * 8 + 2;
            if (lengthX * lengthY * lengthZ * bytesPerCell >= 2 ** 32) {
                panel.showWarning('Массивы расчёта для этой сетки превышают адресное пространство WebAssembly (4 ГиБ).');
                return false;
            }

            if (Math.min(lengthX, lengthY, lengthZ) === 1 && !makeMask(shape, lengthX, lengthY, lengthZ).some(Boolean)) {
                panel.showWarning('Ни один центр ячейки не попадает в тело. Увеличьте дискретизацию или измените размеры.');
                return false;
            }
            const points = shape === currentShape ? remapHeatPoints(heatPoints, shape, grid) : [];
            const removed = heatPoints.filter(old => !points.some(p => p.id === old.id));
            const previousGrid = { ...GRID };
            const previousPoints = [...heatPoints];
            const previousSelectedIds = new Set(selectedIds);
            const previousNextId = nextId;
            if (removed.length || draft) {
                const warning = removed.length ? `\nБудут удалены все источники нагрева.` : '';
                if (!window.confirm('Изменение геометрии сбросит все расчёты и закроет редактор.' + warning + '\nПродолжить?')) return false;
            }
            heatPoints.splice(0, heatPoints.length, ...points);

            for (const point of removed) {
                selectedIds.delete(point.id);
            }

            if (shape !== currentShape) nextId = 1;

            Object.assign(GRID, grid);

            if (rebuild(shape, true)) {
                return true;
            }

            // Если перестроение не удалось — возвращаем старое состояние
            heatPoints.splice(0, heatPoints.length, ...previousPoints);

            selectedIds.clear();
            for (const id of previousSelectedIds) {
                selectedIds.add(id);
            }

            nextId = previousNextId;
            Object.assign(GRID, previousGrid);

            panel.setHeatPoints(heatPoints, selectedIds);
            refreshMarkers();

            return false;
        },

        onInitialChange: (celsius) => {
            settings.initialCelsius = celsius;
            rebuild();
        },

        onAmbientChange: (celsius) => {
            settings.ambientCelsius = celsius;
            rebuild();
        },

        onPhysicsChange: (materialId, environmentId) => {
            settings.materialId = materialId;
            settings.environmentId = environmentId;
            rebuild();
        },

        // клик по сохранённой точке только подсвечивает её
        onHeatPointToggle: (id) => {
            if (selectedIds.has(id)) {
                selectedIds.delete(id);
            } else {
                selectedIds.add(id);
            }

            panel.setHeatPoints(heatPoints, selectedIds);
            refreshMarkers();
        },

        onAddHeatPoint: () => {
            pauseSimulation();
            panel.setCheckStatus('Добавление источника. Расчёт остановлен.');
        },

        onHeatPointSave: (params) => {
            if (heatPoints.length >= MAX_HEAT_POINTS) {
                panel.setCheckStatus(`Можно сохранить не больше ${MAX_HEAT_POINTS} точек`);
                return false;
            }
            
            const usedNames = new Set(heatPoints.map(point => point.name.trim().toLowerCase()));
            let number = 1;
            while (usedNames.has(`точка ${number}`)) {
                number++;
            }

            const point: HeatPoint = {
                ...params,
                id: nextId,
                name: params.name?.trim() || `Точка ${number}`,
                startedAt: time,
            };
            try {
                sendHeatPoint(point);
            } catch (err) {
                showError(err);
                return false;
            }
            nextId++;
            heatPoints.push(point);
            selectedIds.add(point.id);
            panel.setCheckStatus('');
            panel.setHeatPoints(heatPoints, selectedIds);
            return true;
        },

        onHeatPointRemove: (id) => {
            const index = heatPoints.findIndex((p) => p.id === id);
            if (index === -1) return;
            const wasRunning = simTimer !== null;
            pauseSimulation();
            try {
                removeHeatPoint(heatPoints[index], time);
            } catch (err) {
                showError(err);
                return;
            }
            heatPoints.splice(index, 1);
            selectedIds.delete(id);
            panel.setHeatPoints(heatPoints, selectedIds);
            refreshMarkers();
            panel.setCheckStatus(wasRunning ? 'Точка удалена. Нажмите «Пуск», чтобы продолжить.' : '');
        },

        onPickStart: () => viewer!.startPicking((point) => panel.setPickedPosition(point)),
        onPickCancel: () => viewer!.stopPicking(),

        onDraftChange: (newDraft) => {
            draft = newDraft;
            refreshMarkers();
        },

        onCutChange: (cuts) => viewer!.setCut(cuts),

        onGridChange: (visible) => viewer!.setGridVisible(visible),
        onLightingChange: (enabled) => viewer!.setLighting(enabled),
        onLegendChange: (visible) => viewport.classList.toggle('hide-legend', !visible),
        onMarkersChange: (visible) => {
            showMarkers = visible;
            refreshMarkers();
        },
        onResetView: () => viewer!.resetView(),
        onStep: () => playSimulation(STEP_SEC, true),
        onReset: () => rebuild(),
        onSpeedChange: (value) => { speed = value; },
        onPlay: () => playSimulation(),
        onCheck: playSimulation,
        onPause: () => {
            pauseSimulation();
            panel.setCheckStatus('');
        },
        onThemeChange: (theme) => {
            viewer?.setTheme(theme);
            education.drawHistory();
        },
    });

    const workspace = document.createElement('main');
    workspace.classList.add('workspace');
    workspace.append(viewport, panel.element);

    const footer = document.createElement('footer');
    footer.classList.add('app-footer');
    const credit = document.createElement('span');
    credit.textContent = 'Developed by';
    const separator = document.createElement('em');
    separator.textContent = '&';
    footer.append(credit, 'Miwm64', separator, 'kessi.kissa');

    layout.append(panel.topbar, workspace, footer);
    document.body.appendChild(layout);

    const education = createEducationPanel();

    const educationOpen = localStorage.getItem('dormouse-education-open') === 'true';
    education.element.hidden = !educationOpen;
    education.toggle.classList.toggle('active', educationOpen);
    education.toggle.setAttribute('aria-expanded', String(educationOpen));
    viewport.classList.toggle('has-education', educationOpen);
    panel.topbar.append(education.toggle);
    viewer = createViewer(viewport, education.selectPoint);
    viewport.append(education.element, panel.sourcesElement);
    education.toggle.addEventListener('click', () => {
        viewport.classList.toggle('has-education', !education.element.hidden);
    });
    const savedTheme = document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
    viewer.setTheme(savedTheme);
    viewport.appendChild(panel.toggleButton);
    createPaletteLegend(viewport);

    function refreshMarkers() {
        if (!showMarkers) {
            viewer?.setMarkers([]);
            return;
        }
        const markers: Marker[] = heatPoints.filter(p => remainingTime(p, time) > 1e-9).map((point): Marker => ({
            position: point.position,
            radius: point.radius,
            color: point.color,
            state: selectedIds.has(point.id) ? 'selected' : 'saved',
        }));

        if (draft?.position) {
            markers.push({ position: draft.position, radius: draft.radius, state: 'preview' });
        }

        viewer?.setMarkers(markers);
    }

    function rebuild(shape: Shape = currentShape, geometryChanged = false) {
        pauseSimulation();
        panel.closeDraft();
        try {
            const data = getData(shape, heatPoints, settings);
            if (geometryChanged) viewer!.showShape(shape, data);
            else viewer!.updateTemperatures(data.bytes);
            currentShape = shape;
            time = 0;
            panel.setActiveShape(shape);
            panel.setStopwatch(time);
            education.reset();
            panel.setFailed(false);
            panel.setHeatPoints(heatPoints, selectedIds);
            panel.setCheckStatus('');
            refreshMarkers();
            return true;
        } catch (err) {
            showError(err);
            return false;
        }
    }

    viewer.showShape(currentShape, getData(currentShape, heatPoints, settings));
    panel.setActiveShape(currentShape);
}

loadWasm()
    .then(start)
    .catch((error: Error) => {
        console.error(error);
        document.body.classList.add('startup-error');
        document.body.textContent = `Ошибка запуска: ${error.message}`;
    });