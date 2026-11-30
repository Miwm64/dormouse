import { SHAPES, type Shape } from '../data/shapes';
import {
    T_MIN,
    T_MAX,
    MATERIALS,
    ENVIRONMENTS,
    type HeatPoint,
    type HeatPointDraft,
    type HeatPointParams,
    type Point3D,
    type MaterialId,
    type EnvironmentId,
} from '../data/data';


export type Panel = {
    element: HTMLElement;
    topbar: HTMLElement;
    toggleButton: HTMLButtonElement;
    setActiveShape(shape: Shape): void;

    setHeatPoints(points: HeatPoint[], selectedIds: Set<number>): void;
    setPickedPosition(position: Point3D): void;
    setCheckStatus(text: string): void;
    showDestructionWarning(text: string): void;
    setRunning(running: boolean): void;
    setStopwatch(seconds: number): void;
};

export function createPanel(options: {
    onShapeChange: (shape: Shape) => void;
    onAmbientChange: (celsius: number) => void;
    onPhysicsChange: (materialId: MaterialId, environmentId: EnvironmentId) => void;
    onHeatPointToggle: (id: number) => void;
    onHeatPointSave: (params: HeatPointParams) => void;
    onHeatPointRemove: (id: number) => void;
    onPickStart: () => void;
    onPickCancel: () => void;
    onDraftChange: (draft: HeatPointDraft | null) => void;
    onCutChange: (percent: number) => void;
    onCheck: () => void;
    onPlay: () => void;
    onPause: () => void;
    onThemeChange: (theme: 'dark' | 'light') => void;
}): Panel {
    const element = document.createElement('aside');
    element.classList.add('side-panel');

    // Верхняя панель: название, секундомер и управление симуляцией.
    const topbar = document.createElement('header');
    topbar.classList.add('topbar');

    const brand = document.createElement('div');
    brand.classList.add('brand');
    brand.textContent = 'Dormouse';

    const appTitle = document.createElement('div');
    appTitle.classList.add('app-title');
    appTitle.textContent = 'Тепловая симуляция';

    const topControls = document.createElement('div');
    topControls.classList.add('top-controls');

    const headingRow = document.createElement('div');
    headingRow.classList.add('panel-heading');

    const heading = document.createElement('h2');
    heading.textContent = 'Параметры';

    // Переключение только цветовой темы; логика симуляции не затрагивается.
    const themeButton = document.createElement('button');
    themeButton.type = 'button';
    themeButton.classList.add('control-button', 'theme-toggle');

    const savedTheme = localStorage.getItem('dormouse-theme');
    const initialTheme = savedTheme === 'light' ? 'light' : 'dark';
    document.documentElement.dataset.theme = initialTheme;

    const updateThemeButton = () => {
        const isLight = document.documentElement.dataset.theme === 'light';
        themeButton.textContent = isLight ? '☾ Тёмная' : '☀ Светлая';
        themeButton.title = isLight ? 'Включить тёмную тему' : 'Включить светлую тему';
        themeButton.setAttribute('aria-label', themeButton.title);
    };

    themeButton.addEventListener('click', () => {
        const nextTheme = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
        document.documentElement.dataset.theme = nextTheme;
        localStorage.setItem('dormouse-theme', nextTheme);
        updateThemeButton();
        options.onThemeChange(nextTheme);
    });
    updateThemeButton();

    headingRow.append(heading, themeButton);
    element.append(headingRow);

    //сохранённые точки нагрева
    const pointsSection = document.createElement('section');
    pointsSection.classList.add('points-section');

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
    ambientSection.classList.add('ambient-section');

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
    });

    // бек пересобираем только когда ползунок отпустили
    ambientInput.addEventListener('change', () => {
        options.onAmbientChange(Number(ambientInput.value));
    });

    ambientBox.append(ambientLabel, ambientInput);
    ambientSection.append(ambientTitle, ambientBox);
    // Материал и окружающая среда (значения соответствуют Simulator API).
    const physicsSection = document.createElement('section');
    physicsSection.classList.add('physics-section');
    const physicsTitle = document.createElement('h3');
    physicsTitle.textContent = 'Физические параметры';

    const materialLabel = document.createElement('label');
    materialLabel.classList.add('slider-label');
    materialLabel.textContent = 'Материал';
    const materialSelect = document.createElement('select');
    materialSelect.classList.add('control-button');
    materialSelect.style.width = '100%';
    for (const [value, label] of MATERIALS) {
        const option = document.createElement('option');
        option.value = value;
        option.textContent = label;
        materialSelect.append(option);
    }
    materialSelect.value = 'aluminum';

    const environmentLabel = document.createElement('label');
    environmentLabel.classList.add('slider-label');
    environmentLabel.textContent = 'Среда';
    const environmentSelect = document.createElement('select');
    environmentSelect.classList.add('control-button');
    environmentSelect.style.width = '100%';
    for (const [value, label] of ENVIRONMENTS) {
        const option = document.createElement('option');
        option.value = value;
        option.textContent = label;
        environmentSelect.append(option);
    }
    environmentSelect.value = 'air';
    const applyPhysics = () => options.onPhysicsChange(materialSelect.value as MaterialId, environmentSelect.value as EnvironmentId);
    materialSelect.addEventListener('change', applyPhysics);
    environmentSelect.addEventListener('change', applyPhysics);
    physicsSection.append(physicsTitle, materialLabel, materialSelect, environmentLabel, environmentSelect);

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

    // проверка
    const checkSection = document.createElement('section');
    checkSection.style.marginTop = '20px';

    const playButton = document.createElement('button');
    playButton.textContent = 'Пуск';
    playButton.classList.add('control-button');
    playButton.addEventListener('click', () => options.onPlay());

    const pauseButton = document.createElement('button');
    pauseButton.textContent = 'Пауза';
    pauseButton.classList.add('control-button');
    pauseButton.disabled = true;
    pauseButton.addEventListener('click', () => options.onPause());

    const checkButton = document.createElement('button');
    checkButton.textContent = 'Проверить';
    checkButton.classList.add('control-button');
    checkButton.style.width = '100%';
    checkButton.style.textAlign = 'center';
    checkButton.addEventListener('click', () => options.onCheck());

    const stopwatchSection = document.createElement('div');
    stopwatchSection.style.margin = '10px 0';
    const stopwatchLabel = document.createElement('div');
    stopwatchLabel.classList.add('slider-label');
    stopwatchLabel.textContent = 'Время симуляции';
    const stopwatchValue = document.createElement('div');
    stopwatchValue.textContent = '00:00.0';
    stopwatchValue.style.fontSize = '1.35rem';
    stopwatchValue.style.fontVariantNumeric = 'tabular-nums';
    stopwatchValue.style.fontWeight = '600';
    stopwatchSection.append(stopwatchLabel, stopwatchValue);

    // Кнопки запуска и секундомер находятся в верхней панели.
    topControls.append(stopwatchSection, playButton, pauseButton);
    topbar.append(brand, appTitle, topControls);

    const checkStatus = document.createElement('div');
    checkStatus.classList.add('hint');
    checkStatus.style.marginTop = '8px';

    // Предупреждение о разрушении материала.
    const warningOverlay = document.createElement('div');
    warningOverlay.classList.add('warning-overlay');

    const warningDialog = document.createElement('div');
    warningDialog.setAttribute('role', 'alertdialog');
    warningDialog.setAttribute('aria-modal', 'true');
    warningDialog.classList.add('warning-dialog');

    const warningTitle = document.createElement('h3');
    warningTitle.textContent = 'Разрушение материала';
    warningTitle.classList.add('warning-title');

    const warningText = document.createElement('p');
    warningText.classList.add('warning-text');

    const warningClose = document.createElement('button');
    warningClose.textContent = 'Понятно';
    warningClose.classList.add('control-button');
    warningClose.addEventListener('click', () => {
        warningOverlay.style.display = 'none';
    });

    warningDialog.append(warningTitle, warningText, warningClose);
    warningOverlay.append(warningDialog);
    warningOverlay.addEventListener('click', (event) => {
        if (event.target === warningOverlay) warningOverlay.style.display = 'none';
    });
    document.body.append(warningOverlay);

    checkSection.append(checkButton, checkStatus);

    // сборка
    element.append(pointsSection, ambientSection, physicsSection, shapeSection, cutSection, checkSection);

    const resizeHandle = document.createElement('div');
    resizeHandle.classList.add('panel-resize-handle');
    resizeHandle.setAttribute('role', 'separator');
    resizeHandle.setAttribute('aria-orientation', 'vertical');
    resizeHandle.setAttribute('aria-label', 'Изменить ширину панели');
    element.prepend(resizeHandle);

    let savedPanelWidth = window.innerWidth <= 760
        ? Math.min(window.innerWidth * 0.42, 320)
        : Math.max(window.innerWidth * 0.2, 220);
    let resizeStartX = 0;
    let resizeStartWidth = 0;
    let isResizing = false;

    const applyPanelWidth = (width: number) => {
        savedPanelWidth = Math.min(
            Math.max(width, 180),
            Math.max(220, window.innerWidth * 0.65),
        );
        element.style.setProperty('--panel-width', `${savedPanelWidth}px`);
        element.style.flexBasis = `${savedPanelWidth}px`;
    };

    resizeHandle.addEventListener('pointerdown', (event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        isResizing = true;
        resizeStartX = event.clientX;
        resizeStartWidth = element.getBoundingClientRect().width;
        document.body.style.cursor = 'col-resize';
        document.body.style.userSelect = 'none';
    });

    window.addEventListener('pointermove', (event) => {
        if (!isResizing) return;
        event.preventDefault();
        const width = resizeStartWidth + resizeStartX - event.clientX;
        if (width <= 90) {
            element.classList.add('collapsed');
            return;
        }
        element.classList.remove('collapsed');
        applyPanelWidth(width);
    });

    const stopResizing = () => {
        if (!isResizing) return;
        isResizing = false;
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
    };
    window.addEventListener('pointerup', stopResizing);
    window.addEventListener('pointercancel', stopResizing);

    const toggleButton = document.createElement('button');
    toggleButton.classList.add('panel-toggle');
    toggleButton.textContent = '☰';
    toggleButton.title = 'Показать / скрыть панель';
    toggleButton.addEventListener('click', () => {
        const shouldExpand = element.classList.contains('collapsed');
        element.classList.toggle('collapsed', !shouldExpand);
        if (shouldExpand) applyPanelWidth(savedPanelWidth);
    });

    return {
        element,
        topbar,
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
                const row = document.createElement('div');
                row.classList.add('button-row');

                const button = document.createElement('button');
                button.textContent = `${point.name}: ${point.temperature} °C, радиус ${point.radius}`;
                button.classList.add('control-button');
                button.classList.toggle('active', selectedIds.has(point.id));
                button.addEventListener('click', () => options.onHeatPointToggle(point.id));

                const removeButton = document.createElement('button');
                removeButton.textContent = '✕';
                removeButton.title = 'Удалить точку';
                removeButton.classList.add('control-button');
                removeButton.style.flex = '0 0 auto';
                removeButton.addEventListener('click', () => options.onHeatPointRemove(point.id));

                row.append(button, removeButton);
                pointList.append(row);
            }
        },

        setPickedPosition(picked) {
            picking = false;
            position = picked;
            updateMenu();
        },

        setCheckStatus(text) {
            checkStatus.textContent = text;
        },

        showDestructionWarning(text) {
            warningText.textContent = text;
            warningOverlay.style.display = 'flex';
            warningClose.focus();
        },

        setStopwatch(seconds) {
            const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
            const minutes = Math.floor(safe / 60);
            const wholeSeconds = Math.floor(safe % 60);
            const tenths = Math.floor((safe % 1) * 10);
            stopwatchValue.textContent = `${String(minutes).padStart(2, '0')}:${String(wholeSeconds).padStart(2, '0')}.${tenths}`;
        },

        setRunning(running) {
            playButton.disabled = running;
            pauseButton.disabled = !running;
            playButton.classList.toggle('active', running);
        },
    };
}