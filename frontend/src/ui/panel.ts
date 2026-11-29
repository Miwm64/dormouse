import { SHAPES, type Shape } from '../data/shapes';
import {
    T_MIN,
    T_MAX,
    type HeatPoint,
    type HeatPointDraft,
    type HeatPointParams,
    type Point3D,
} from '../data/data';


export type Panel = {
    element: HTMLElement;
    toggleButton: HTMLButtonElement;
    setActiveShape(shape: Shape): void;

    setHeatPoints(points: HeatPoint[], selectedIds: Set<number>): void;
    setPickedPosition(position: Point3D): void;
};

export function createPanel(options: {
    onShapeChange: (shape: Shape) => void;
    onAmbientChange: (celsius: number) => void;
    onHeatPointToggle: (id: number) => void;
    onHeatPointSave: (params: HeatPointParams) => void;
    onPickStart: () => void;
    onPickCancel: () => void;
    onDraftChange: (draft: HeatPointDraft | null) => void;
    onCutChange: (percent: number) => void;
}): Panel {
    const element = document.createElement('aside');
    element.classList.add('side-panel');

    const heading = document.createElement('h2');
    heading.textContent = 'Параметры';

    element.append(heading);

    //сохранённые точки нагрева
    const pointsSection = document.createElement('section');

    const pointsTitle = document.createElement('h3');
    pointsTitle.textContent = 'Точки нагрева';

    const pointList = document.createElement('div');
    pointList.classList.add('point-list');

    const emptyText = document.createElement('div');
    emptyText.classList.add('hint');
    emptyText.textContent = 'Пока нет сохранённых точек';
    pointList.append(emptyText);

    // открывает меню 
    const addButton = document.createElement('button');
    addButton.textContent = '＋ Добавить точку';
    addButton.classList.add('control-button');


    //меню новой точки
    const menu = document.createElement('div');
    menu.classList.add('point-menu');

    const menuTitle = document.createElement('div');
    menuTitle.classList.add('menu-title');
    menuTitle.textContent = 'Новая точка нагрева';

    //температура точки нагрева
    const temperatureBox = document.createElement('div');
    temperatureBox.classList.add('slider');

    const temperatureLabel = document.createElement('div');
    temperatureLabel.classList.add('slider-label');
    temperatureLabel.textContent = 'Температура: 800 °C';

    const temperatureInput = document.createElement('input');
    temperatureInput.type = 'range';
    temperatureInput.min = String(T_MIN);
    temperatureInput.max = String(T_MAX);
    temperatureInput.step = '1';
    temperatureInput.value = '800';

    temperatureBox.append(temperatureLabel, temperatureInput);

    //размер точки нагрева (радиус в ячейках)
    const radiusBox = document.createElement('div');
    radiusBox.classList.add('slider');

    const radiusLabel = document.createElement('div');
    radiusLabel.classList.add('slider-label');
    radiusLabel.textContent = 'Размер (радиус): 2 яч.';

    const radiusInput = document.createElement('input');
    radiusInput.type = 'range';
    radiusInput.min = '1';
    radiusInput.max = '10';
    radiusInput.step = '0.5';
    radiusInput.value = '2';

    radiusBox.append(radiusLabel, radiusInput);

    // кнопка «ткнуть» точку на фигуре и подпись с позицией
    const pickButton = document.createElement('button');
    pickButton.textContent = 'Указать на фигуре';
    pickButton.classList.add('control-button');

    const positionText = document.createElement('div');
    positionText.classList.add('hint');
    positionText.textContent = 'Точка на фигуре не выбрана';

     // «Сохранить» и «Отмена»
    const buttonRow = document.createElement('div');
    buttonRow.classList.add('button-row');

    const saveButton = document.createElement('button');
    saveButton.textContent = 'Сохранить';
    saveButton.classList.add('control-button');
    saveButton.disabled = true; // пока не выбрана позиция, сохранять нечего

    const cancelButton = document.createElement('button');
    cancelButton.textContent = 'Отмена';
    cancelButton.classList.add('control-button');

    buttonRow.append(saveButton, cancelButton);

    menu.append(menuTitle, temperatureBox, radiusBox, pickButton, positionText, buttonRow);
    pointsSection.append(pointsTitle, pointList, addButton, menu);


    // функционал меню
    let menuOpen = false;
    let picking = false; // ждём клика по фигуре
    let position: Point3D | null = null; // выбранная позиция

    function updateMenu() {
        menu.classList.toggle('open', menuOpen);
        addButton.hidden = menuOpen;

        pickButton.classList.toggle('active', picking);
        pickButton.textContent = picking
            ? 'Кликните по фигуре…'
            : position
              ? 'Указать заново'
              : 'Указать на фигуре';

        positionText.textContent = position
            ? `Позиция: ${position.x.toFixed(1)}, ${position.y.toFixed(1)}, ${position.z.toFixed(1)}`
            : 'Точка на фигуре не выбрана';

        saveButton.disabled = !position;

        options.onDraftChange(
            menuOpen
                ? {
                      temperature: Number(temperatureInput.value),
                      radius: Number(radiusInput.value),
                      position,
                  }
                : null,
        );
    }

    temperatureInput.addEventListener('input', () => {
        temperatureLabel.textContent = `Температура: ${temperatureInput.value} °C`;
        updateMenu();
    });

    radiusInput.addEventListener('input', () => {
        radiusLabel.textContent = `Размер (радиус): ${radiusInput.value} яч.`;
        updateMenu();
    });

    addButton.addEventListener('click', () => {
        menuOpen = true;
        position = null;
        updateMenu();
    });

    pickButton.addEventListener('click', () => {
        picking = !picking;
        if (picking) options.onPickStart();
        else options.onPickCancel();
        updateMenu();
    });

    saveButton.addEventListener('click', () => {
        if (!position) return;
        options.onHeatPointSave({
            temperature: Number(temperatureInput.value),
            radius: Number(radiusInput.value),
            position,
        });

        // закрываем меню (то же, что в «Отмена»)
        if (picking) {
            picking = false;
            options.onPickCancel();
        }
        menuOpen = false;
        position = null;
        updateMenu();
    });

    cancelButton.addEventListener('click', () => {
        if (picking) {
            picking = false;
            options.onPickCancel();
        }
        menuOpen = false;
        position = null;
        updateMenu();
    });

    //температура окружающего фвоздуха
    const ambientSection = document.createElement('section');

    const ambientTitle = document.createElement('h3');
    ambientTitle.textContent = 'Окружающий воздух';

    const ambientBox = document.createElement('div');
    ambientBox.classList.add('slider');

    const ambientLabel = document.createElement('div');
    ambientLabel.classList.add('slider-label');
    ambientLabel.textContent = 'Температура: 20 °C';

    const ambientInput = document.createElement('input');
    ambientInput.type = 'range';
    ambientInput.min = String(T_MIN);
    ambientInput.max = String(T_MAX);
    ambientInput.step = '1';
    ambientInput.value = '20';

    ambientInput.addEventListener('input', () => {
        ambientLabel.textContent = `Температура: ${ambientInput.value} °C`;
        options.onAmbientChange(Number(ambientInput.value));
    });

    ambientBox.append(ambientLabel, ambientInput);
    ambientSection.append(ambientTitle, ambientBox);
    //форма фигуры

    const shapeSection = document.createElement('section');

    const shapeTitle = document.createElement('h3');
    shapeTitle.textContent = 'Форма';

    const shapeList = document.createElement('div');
    shapeList.classList.add('shape-list');

    const buttons = new Map<Shape, HTMLButtonElement>();
    for (const { id, label } of SHAPES) {
        const button = document.createElement('button');
        button.textContent = label;
        button.classList.add('control-button');
        button.addEventListener('click', () => options.onShapeChange(id));
        shapeList.appendChild(button);
        buttons.set(id, button);
    }

    shapeSection.append(shapeTitle, shapeList);

    //сечение по y
    const cutSection = document.createElement('section');

    const cutTitle = document.createElement('h3');
    cutTitle.textContent = 'Сечение';

    const cutBox = document.createElement('div');
    cutBox.classList.add('slider');

    const cutLabel = document.createElement('div');
    cutLabel.classList.add('slider-label');
    cutLabel.textContent = 'Срез по высоте (y): 100 %';

    const cutInput = document.createElement('input');
    cutInput.type = 'range';
    cutInput.min = '0';
    cutInput.max = '100';
    cutInput.step = '1';
    cutInput.value = '100';

    cutInput.addEventListener('input', () => {
        cutLabel.textContent = `Срез по высоте (y): ${cutInput.value} %`;
        options.onCutChange(Number(cutInput.value));
    });

    cutBox.append(cutLabel, cutInput);
    cutSection.append(cutTitle, cutBox);

    // сборка
    element.append(pointsSection, ambientSection, shapeSection, cutSection);

    const toggleButton = document.createElement('button');
    toggleButton.classList.add('panel-toggle');
    toggleButton.textContent = '☰';
    toggleButton.title = 'Показать / скрыть панель';
    toggleButton.addEventListener('click', () => element.classList.toggle('collapsed'));

    return {
        element,
        toggleButton,
        setActiveShape(shape) {
            for (const [id, button] of buttons) {
                button.classList.toggle('active', id === shape);
            }
        },

        setHeatPoints(points, selectedIds) {
            pointList.replaceChildren();

            if (points.length === 0) {
                pointList.append(emptyText);
                return;
            }

            for (const point of points) {
                const button = document.createElement('button');
                button.textContent = `${point.name}: ${point.temperature} °C, радиус ${point.radius}`;
                button.classList.add('control-button');
                button.classList.toggle('active', selectedIds.has(point.id));
                button.addEventListener('click', () => options.onHeatPointToggle(point.id));
                pointList.append(button);
            }
        },

        setPickedPosition(picked) {
            picking = false;
            position = picked;
            updateMenu();
        },
    };
}