import '../style.css';
import { createViewer, type Marker } from './viewer';
import { createPanel } from './ui/panel';
import { createPaletteLegend } from './ui/palette';
import {
    getData,
    sendHeatPoint,
    removeHeatPoint,
    whenBackendReady,
    type HeatPoint,
    type HeatPointDraft,
} from './data/data';
import type { Shape } from './data/shapes';

// start() вызывается только после бека 
function start() {
    const heatPoints: HeatPoint[] = [];
    const selectedIds = new Set<number>(); // подсвечены = отправлены
    let nextId = 1;
    let draft: HeatPointDraft | null = null;

    let currentShape: Shape = 'pyramid';
    const settings = { ambientCelsius: 20 }; // как на ползунке в панели

    const layout = document.createElement('div');
    layout.classList.add('layout');

    const viewport = document.createElement('div');
    viewport.classList.add('viewport');

    const panel = createPanel({
        onShapeChange: show,

        onAmbientChange: (celsius) => {
            settings.ambientCelsius = celsius;
            viewer.updateTemperatures(getData(currentShape, celsius).bytes);
        },

        // подсвеченная точка отправляется в бек
        onHeatPointToggle: (id) => {
            const point = heatPoints.find((p) => p.id === id);
            if (!point) return;

            if (selectedIds.has(id)) {
                removeHeatPoint(id);
                selectedIds.delete(id);
            } else {
                sendHeatPoint(point);
                selectedIds.add(id);
            }
            panel.setHeatPoints(heatPoints, selectedIds);
            refreshMarkers();
        },

        onHeatPointSave: (params) => {
            heatPoints.push({ id: nextId, name: `Точка ${nextId}`, ...params });
            nextId++;
            draft = null;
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
        viewer.showShape(shape, getData(shape, settings.ambientCelsius));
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