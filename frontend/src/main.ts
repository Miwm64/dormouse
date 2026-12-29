import '../style.css';
import { loadWasm } from './script';
import { createViewer, type Marker, type Viewer } from './viewer';
import { createPanel } from './ui/panel';
import { createPaletteLegend } from './ui/palette';
import {
    checkSimulation,
    getData,
    sendHeatPoint,
    removeHeatPoint,
    stepSimulation,
    whenBackendReady,
    MAX_HEAT_POINTS,
    type HeatPoint,
    type HeatPointDraft,
    type MaterialId,
    type EnvironmentId,
} from './data/data';
import type { Shape } from './data/shapes';

const STEP_MS = 100;  // как часто делаем шаг симуляции
const STEP_SEC = 0.1; // на сколько секунд модели продвигаем за шаг

// start() вызывается только после загрузки бека
function start() {
    const heatPoints: HeatPoint[] = [];
    const selectedIds = new Set<number>(); // подсвеченные точки
    let nextId = 1;
    let draft: HeatPointDraft | null = null;

    let currentShape: Shape = 'pyramid';
    const settings = {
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
            window.clearInterval(simTimer);
            simTimer = null;
        }
        panel.setRunning(false);
    }

    function playSimulation() {
        if (simTimer !== null) return;
        panel.setRunning(true);
        panel.setCheckStatus('Симуляция запущена...');

        simTimer = window.setInterval(() => {
            try {
                const result = stepSimulation(
                    currentShape, settings.ambientCelsius, heatPoints, STEP_SEC, settings,
                );
                viewer!.updateTemperatures(result.bytes);
                panel.setStopwatch(result.simulationTime);

                if (result.destroyed) {
                    pauseSimulation();
                    panel.setCheckStatus(result.message);
                    panel.showDestructionWarning(result.message);
                }
            } catch (err) {
                pauseSimulation();
                showError(err);
            }
        }, STEP_MS);
    }

    const layout = document.createElement('div');
    layout.classList.add('layout');

    const viewport = document.createElement('div');
    viewport.classList.add('viewport');

    const panel = createPanel({
        onShapeChange: (shape) => {
            pauseSimulation();
            selectedIds.clear();
            try {
                show(shape);
            } catch (err) {
                showError(err);
            }
            panel.setHeatPoints(heatPoints, selectedIds);
            refreshMarkers();
        },

        onAmbientChange: (celsius) => {
            pauseSimulation();
            settings.ambientCelsius = celsius;
            selectedIds.clear();
            rebuild();
            panel.setHeatPoints(heatPoints, selectedIds);
            refreshMarkers();
        },

        onPhysicsChange: (materialId, environmentId) => {
            pauseSimulation();
            settings.materialId = materialId;
            settings.environmentId = environmentId;
            rebuild('Физические параметры обновлены; расчёт сброшен.');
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

        onHeatPointSave: (params) => {
            if (heatPoints.length >= MAX_HEAT_POINTS) {
                panel.setCheckStatus(`Можно сохранить не больше ${MAX_HEAT_POINTS} точек`);
                return;
            }

            const point: HeatPoint = { id: nextId, name: `Точка ${nextId}`, ...params };
            nextId++;
            heatPoints.push(point);
            selectedIds.add(point.id);
            draft = null;

            try {
                sendHeatPoint(point); // сразу в бек, в том числе во время расчёта
            } catch (err) {
                showError(err);
            }
            panel.setHeatPoints(heatPoints, selectedIds);
            refreshMarkers();
        },

        onHeatPointRemove: (id) => {
            const index = heatPoints.findIndex((p) => p.id === id);
            if (index === -1) return;

            // Убирать источник из идущего расчёта нельзя незаметно: останавливаем расчёт
            // и говорим об этом. «Пуск» продолжит его уже без этой точки.
            const wasRunning = simTimer !== null;
            pauseSimulation();

            removeHeatPoint(id);
            heatPoints.splice(index, 1);
            selectedIds.delete(id);
            panel.setHeatPoints(heatPoints, selectedIds);
            refreshMarkers();

            if (wasRunning) {
                panel.setCheckStatus('Расчёт остановлен: точка нагрева удалена. «Пуск» продолжит без неё.');
            }
        },

        onPickStart: () => viewer!.startPicking((point) => panel.setPickedPosition(point)),
        onPickCancel: () => viewer!.stopPicking(),

        onDraftChange: (newDraft) => {
            draft = newDraft;
            refreshMarkers();
        },

        onCutChange: (percent) => viewer!.setCut(percent / 100),

        onCheck: () => {
            pauseSimulation();
            try {
                const result = checkSimulation(
                    currentShape, settings.ambientCelsius, heatPoints, settings,
                );
                viewer!.updateTemperatures(result.bytes);
                panel.setCheckStatus(result.message);
                panel.setStopwatch(result.simulationTime);
                if (result.destroyed) panel.showDestructionWarning(result.message);
            } catch (err) {
                showError(err);
            }
        },

        onPlay: playSimulation,
        onPause: pauseSimulation,
        onThemeChange: (theme) => viewer?.setTheme(theme),
    });

    const workspace = document.createElement('main');
    workspace.classList.add('workspace');
    workspace.append(viewport, panel.element);

    const footer = document.createElement('footer');
    footer.classList.add('app-footer');
    footer.textContent = 'Developed by Miwm64 && kessi.kissa';

    layout.append(panel.topbar, workspace, footer);
    document.body.appendChild(layout);

    viewer = createViewer(viewport);
    const savedTheme = localStorage.getItem('dormouse-theme') === 'light' ? 'light' : 'dark';
    viewer.setTheme(savedTheme);
    viewport.appendChild(panel.toggleButton);
    createPaletteLegend(viewport);

    function refreshMarkers() {
        const markers: Marker[] = heatPoints.map((point): Marker => ({
            position: point.position,
            radius: point.radius,
            state: selectedIds.has(point.id) ? 'selected' : 'saved',
        }));

        if (draft?.position) {
            markers.push({ position: draft.position, radius: draft.radius, state: 'preview' });
        }

        viewer?.setMarkers(markers);
    }

    // Показывает фигуру с начальными температурами (сцена в беке собирается заново)
    function show(shape: Shape) {
        viewer!.showShape(shape, getData(shape, settings.ambientCelsius, heatPoints, settings));
        panel.setStopwatch(0);
        currentShape = shape;
        panel.setActiveShape(shape);
    }

    // То же для текущей фигуры, когда изменились воздух или физика
    function rebuild(message?: string) {
        try {
            viewer!.updateTemperatures(
                getData(currentShape, settings.ambientCelsius, heatPoints, settings).bytes,
            );
            panel.setStopwatch(0);
            if (message) panel.setCheckStatus(message);
        } catch (err) {
            showError(err);
        }
    }

    show(currentShape); // начальная фигура
}

loadWasm()
    .then(whenBackendReady)
    .then(start)
    .catch((error: Error) => {
        console.error(error);
        document.body.classList.add('startup-error');
        document.body.textContent = `Ошибка запуска: ${error.message}`;
    });