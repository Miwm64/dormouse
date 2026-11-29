import '../style.css';
import { createViewer, type Marker } from './viewer';
import { createPanel } from './ui/panel';
import { createPaletteLegend } from './ui/palette';
import {
    checkSimulation,
    getData,
    sendHeatPoint,
    removeHeatPoint,
    stepSimulation,
    whenBackendReady,
    type HeatPoint,
    type HeatPointDraft,
    type MaterialId,
    type EnvironmentId,
} from './data/data';
import type { Shape } from './data/shapes';

const STEP_MS = 100;
const STEP_SEC = 0.1;

// start() вызывается только после бека 
function start() {
    const heatPoints: HeatPoint[] = [];
    const selectedIds = new Set<number>(); // подсвечены = отправлены
    let nextId = 1;
    let draft: HeatPointDraft | null = null;

    let currentShape: Shape = 'pyramid';
    const settings = { ambientCelsius: 20, materialId: 'aluminum' as MaterialId, environmentId: 'air' as EnvironmentId };

    let simTimer: number | null = null;
    let stepping = false;
    let tickCount = 0;

    console.log('[DBG] start() запущен, фигура:', currentShape, 'воздух:', settings.ambientCelsius);

    const layout = document.createElement('div');
    layout.classList.add('layout');

    const viewport = document.createElement('div');
    viewport.classList.add('viewport');

    function pauseSimulation() {
        console.log('[DBG] pauseSimulation(), simTimer =', simTimer);
        if (simTimer !== null) {
            window.clearInterval(simTimer);
            simTimer = null;
        }
        panel.setRunning(false);
    }

    function playSimulation() {
        console.log('[DBG] playSimulation() вызван, simTimer =', simTimer, 'heatPoints =', heatPoints, 'selectedIds =', [...selectedIds]);
        if (simTimer !== null) return;
        panel.setRunning(true);
        panel.setCheckStatus('Симуляция запущена...');
        
        const initialPoints = heatPoints;
        console.log('[DBG] initialPoints перед стартом:', initialPoints);
        for (const pt of initialPoints) {
            sendHeatPoint(pt);
        }

        tickCount = 0;
        simTimer = window.setInterval(() => {
            if (stepping) return;
            stepping = true;
            tickCount++;
            try {
                const activePoints = heatPoints;
                const res = stepSimulation(currentShape, settings.ambientCelsius, activePoints, STEP_SEC, settings);

                if (tickCount === 1 || tickCount % 10 === 0) {
                    let minB = 255, maxB = 0;
                    for (let i = 0; i < res.bytes.length; i++) {
                        const v = res.bytes[i];
                        if (v < minB) minB = v;
                        if (v > maxB) maxB = v;
                    }
                    console.log(`[DBG] tick #${tickCount}: bytes min=${minB}, max=${maxB}, stopped=${res.stopped}`);
                }

                viewer.updateTemperatures(res.bytes);
                panel.setStopwatch(res.simulationTime);
                if (res.stopped) {
                    pauseSimulation();
                    if (res.message) panel.setCheckStatus(res.message);
                    if (res.message?.startsWith('Фигура разрушена:')) {
                        panel.showDestructionWarning(res.message);
                    }
                }
            } catch (err) {
                console.error('[DBG] ошибка в шаге симуляции:', err);
                pauseSimulation();
                const msg = err instanceof Error ? err.message : String(err);
                panel.setCheckStatus(`Ошибка: ${msg}`);
            } finally {
                stepping = false;
            }
        }, STEP_MS);
    }

    const panel = createPanel({
        onShapeChange: (shape) => {
            console.log('[DBG] onShapeChange:', shape);
            pauseSimulation();
            selectedIds.clear();
            show(shape);
            panel.setHeatPoints(heatPoints, selectedIds);
            refreshMarkers();
        },

        onAmbientChange: (celsius) => {
            console.log('[DBG] onAmbientChange:', celsius);
            pauseSimulation();
            settings.ambientCelsius = celsius;
            selectedIds.clear();
            try {
                viewer.updateTemperatures(getData(currentShape, celsius, heatPoints, settings).bytes);
                panel.setStopwatch(0);
            } catch (err) {
                console.error('[DBG] ошибка в onAmbientChange:', err);
                const msg = err instanceof Error ? err.message : String(err);
                panel.setCheckStatus(`Ошибка: ${msg}`);
            }
            panel.setHeatPoints(heatPoints, selectedIds);
            refreshMarkers();
        },

        onPhysicsChange: (materialId, environmentId) => {
            pauseSimulation();
            settings.materialId = materialId;
            settings.environmentId = environmentId;
            try {
                viewer.updateTemperatures(getData(currentShape, settings.ambientCelsius, heatPoints, settings).bytes);
                panel.setStopwatch(0);
                panel.setCheckStatus('Физические параметры обновлены; расчёт сброшен.');
            } catch (err) {
                const msg = err instanceof Error ? err.message : String(err);
                panel.setCheckStatus(`Ошибка: ${msg}`);
            }
        },

        // подсвеченная точка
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
            const point: HeatPoint = { id: nextId, name: `Точка ${nextId}`, ...params };
            heatPoints.push(point);
            selectedIds.add(point.id);
            sendHeatPoint(point);
            nextId++;
            draft = null;
            panel.setHeatPoints(heatPoints, selectedIds);
            refreshMarkers();
        },

        onHeatPointRemove: (id) => {
            const idx = heatPoints.findIndex((p) => p.id === id);
            if (idx === -1) return;
            removeHeatPoint(id);
            heatPoints.splice(idx, 1);
            selectedIds.delete(id);
            panel.setHeatPoints(heatPoints, selectedIds);
            refreshMarkers();
        },

        onPickStart: () => viewer.startPicking((point) => panel.setPickedPosition(point)),
        onPickCancel: () => viewer.stopPicking(),

        onDraftChange: (newDraft) => {
            draft = newDraft;
            refreshMarkers();
        },

        onCutChange: (percent) => viewer.setCut(percent / 100),

        onCheck: () => {
            pauseSimulation();
            try {
                const pointsToSend = heatPoints;
                const result = checkSimulation(currentShape, settings.ambientCelsius, pointsToSend, settings);
                viewer.updateTemperatures(result.bytes);
                panel.setCheckStatus(result.message);
                panel.setStopwatch(result.simulationTime);
                if (result.destroyed) {
                    panel.showDestructionWarning(result.message);
                }
            } catch (err) {
                const msg = err instanceof Error ? err.message : String(err);
                panel.setCheckStatus(`Ошибка: ${msg}`);
            }
        },

        onPlay: playSimulation,
        onPause: pauseSimulation,
    });

    layout.append(viewport, panel.element);
    document.body.appendChild(layout);

    const viewer = createViewer(viewport);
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

        viewer.setMarkers(markers);
    }

    function show(shape: Shape) {
        viewer.showShape(shape, getData(shape, settings.ambientCelsius, heatPoints, settings));
        panel.setStopwatch(0);
        currentShape = shape;
        panel.setActiveShape(shape);
    }

    show(currentShape); // начальная фигура
}

whenBackendReady()
    .then(start)
    .catch((error: Error) => {
        console.error(error);
        document.body.style.color = '#fff';
        document.body.textContent = `Ошибка запуска: ${error.message}`;
    });