import '../style.css';
import { createViewer, type Marker } from './viewer';
import { createPanel } from './ui/panel';
import { createPaletteLegend } from './ui/palette';
import { getData, type HeatPoint, type HeatPointDraft } from './data/data';
import type { Shape } from './data/shapes';

const heatPoints: HeatPoint[] = [];
const selectedIds = new Set<number>(); // какие из них подсвечены
let nextId = 1;
let draft: HeatPointDraft | null = null;

// TODO: передать в бек (setPhysicsParams) / заглушку, когда они будут это использовать
const settings = { ambientCelsius: 20 };

const layout = document.createElement('div');
layout.classList.add('layout');

const viewport = document.createElement('div');
viewport.classList.add('viewport');

const panel = createPanel({
    onShapeChange: show,

    onAmbientChange: (celsius) => {
        settings.ambientCelsius = celsius;
    },

    onHeatPointToggle: (id) => {
        if (selectedIds.has(id)) selectedIds.delete(id);
        else selectedIds.add(id);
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
    viewer.showShape(shape, getData(shape));
    panel.setActiveShape(shape);
}

show('pyramid'); // начальная фигура