import { SHAPES, type Shape } from '../data/shapes';
import {
    GRID, remainingTime, sceneCoordinates,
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
    showDestructionWarning(text: string, melting: boolean): void;
    closeDraft(): void;
    setFailed(failed: boolean): void;
    setRunning(running: boolean): void;
    setStopwatch(seconds: number, step?: number): void;
};

export function createPanel(options: {
    onSizeChange: (centimeters: number) => void;
    onShapeChange: (shape: Shape) => void;
    onInitialChange: (celsius: number) => void;
    onAmbientChange: (celsius: number) => void;
    onPhysicsChange: (materialId: MaterialId, environmentId: EnvironmentId) => void;
    onHeatPointToggle: (id: number) => void;
    onHeatPointSave: (params: HeatPointParams) => boolean;
    onHeatPointRemove: (id: number) => void;
    onPickStart: () => void;
    onPickCancel: () => void;
    onDraftChange: (draft: HeatPointDraft | null) => void;
    onCutChange: (percent: number, axis: keyof Point3D) => void;
    onGridChange: (visible: boolean) => void;
    onLightingChange: (enabled: boolean) => void;
    onLegendChange: (visible: boolean) => void;
    onMarkersChange: (visible: boolean) => void;
    onResetView: () => void;
    onReset: () => void;
    onStep: () => void;
    onSpeedChange: (speed: number) => void;
    onCheck: (seconds: number) => void;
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
    const logo = document.createElement('button');
    logo.className = 'brand-logo';
    const mouse = document.createElement('img');
    mouse.src = '/favicon.svg';
    mouse.alt = 'Соня';
    logo.append(mouse);
    const message = document.createElement('span');
    message.className = 'brand-message';
    message.hidden = true;
    message.textContent = 'Тише! Я в режиме энергосбережения… zZz';
    let clicks = 0;
    let timer: number | undefined;
    logo.addEventListener('click', () => {
        window.clearTimeout(timer);
        if (++clicks === 5) message.hidden = false;
        timer = window.setTimeout(() => {
            clicks = 0;
            message.hidden = true;
        }, message.hidden ? 1200 : 4000);
    });
    brand.append(logo, 'Dormouse', message);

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
    temperatureLabel.textContent = 'Температура: 100 °C';

    const temperatureInput = document.createElement('input');
    temperatureInput.type = 'range';
    temperatureInput.min = String(T_MIN);
    temperatureInput.max = String(T_MAX);
    temperatureInput.step = '1';
    temperatureInput.value = '100';
    temperatureInput.setAttribute('aria-label', 'Температура источника');

    temperatureBox.append(temperatureLabel, temperatureInput);

    //размер точки нагрева (радиус в ячейках)
    const radiusBox = document.createElement('div');
    radiusBox.classList.add('slider');

    const radiusLabel = document.createElement('div');
    radiusLabel.classList.add('slider-label');
    const radiusText = (r: number) => `Радиус: ${r} яч. (${Number((r * GRID.cellSize * 100).toFixed(4))} см)`;
    radiusLabel.textContent = radiusText(2);

    const radiusInput = document.createElement('input');
    radiusInput.type = 'range';
    radiusInput.min = '1';
    radiusInput.max = '10';
    radiusInput.step = '0.5';
    radiusInput.value = '2';

    radiusInput.setAttribute('aria-label', 'Радиус');
    radiusBox.append(radiusLabel, radiusInput);

    const colorLabel = document.createElement('label');
    colorLabel.className = 'marker-color';
    const colorInput = document.createElement('input');
    colorInput.type = 'color';
    colorInput.value = '#ff8a3d';
    colorLabel.append(colorInput, 'Цвет метки');

    const durationLabel = document.createElement('label');
    durationLabel.className = 'slider-label';
    durationLabel.textContent = 'Время воздействия, с';
    const durationInput = document.createElement('input');
    durationInput.className = 'control-button';
    durationInput.type = 'number';
    durationInput.min = '0.1';
    durationInput.step = '0.1';
    durationInput.required = true;
    durationInput.value = '30';
    durationLabel.append(durationInput);

    const pointError = document.createElement('div');
    pointError.className = 'hint';
    pointError.setAttribute('role', 'alert');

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

    menu.append(menuTitle, temperatureBox, radiusBox, durationLabel, colorLabel, pickButton, positionText, pointError, buttonRow);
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
            ? `Позиция: ${sceneCoordinates(position)}`
            : 'Точка на фигуре не выбрана';

        saveButton.disabled = !position;

        options.onDraftChange(
            menuOpen
                ? {
                    temperature: Number(temperatureInput.value),
                    radius: Number(radiusInput.value),
                    duration: durationInput.valueAsNumber,
                    color: colorInput.value,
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
        radiusLabel.textContent = radiusText(Number(radiusInput.value));
        updateMenu();
    });

    addButton.addEventListener('click', () => {
        pointError.textContent = '';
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
        if (!position || !durationInput.reportValidity()) return;
        if (options.onHeatPointSave({
            temperature: Number(temperatureInput.value),
            radius: Number(radiusInput.value),
            duration: durationInput.valueAsNumber,
            color: colorInput.value,
            position,
        })) closeDraft();
    });

    function closeDraft() {
        if (picking) options.onPickCancel();
        picking = false;
        menuOpen = false;
        position = null;
        pointError.textContent = '';
        updateMenu();
    }
    cancelButton.addEventListener('click', closeDraft);

    const ambientSection = document.createElement('section');
    ambientSection.classList.add('ambient-section');

    function temperatureSlider(title: string, onChange: (value: number) => void) {
        const box = document.createElement('label');
        box.className = 'slider';
        const label = document.createElement('span');
        label.className = 'slider-label';
        const input = document.createElement('input');
        input.type = 'range';
        input.min = String(T_MIN);
        input.max = String(T_MAX);
        input.value = '20';
        input.setAttribute('aria-label', title);
        const update = () => label.textContent = `${title}: ${input.value} °C`;
        update();
        input.addEventListener('input', update);
        input.addEventListener('change', () => onChange(input.valueAsNumber));
        box.append(label, input);
        return box;
    }

    const ambientTitle = document.createElement('h3');
    ambientTitle.textContent = 'Температуры';
    ambientSection.append(ambientTitle,
        temperatureSlider('Тело в начале опыта', options.onInitialChange),
        temperatureSlider('Окружающая среда', options.onAmbientChange));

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

    const gridLabel = document.createElement('div');
    gridLabel.className = 'hint grid-info';
    const size = [GRID.lengthX, GRID.lengthY, GRID.lengthZ];
    const sizeLabel = document.createElement('label');
    sizeLabel.className = 'slider-label';
    sizeLabel.textContent = 'Размер фигуры, см';
    const sizeInput = document.createElement('input');
    sizeInput.type = 'number';
    sizeInput.className = 'control-button';
    sizeInput.min = '2';
    sizeInput.step = '0.1';
    sizeInput.required = true;
    sizeInput.value = String(GRID.lengthX * GRID.cellSize * 100);
    sizeLabel.append(sizeInput);

    function updateDimensions() {
        const cm = GRID.cellSize * 100;
        gridLabel.textContent = `Сетка: ${size.join(' × ')} яч. · Ребро: ${Number(cm.toFixed(3))} см. ` +
            `Габариты: ${size.map(n => Number((n * cm).toFixed(1))).join(' × ')} см`;
        radiusLabel.textContent = radiusText(radiusInput.valueAsNumber);
    }
    updateDimensions();
    sizeInput.addEventListener('change', () => {
        if (!sizeInput.reportValidity()) {
            sizeInput.value = (GRID.lengthX * GRID.cellSize * 100).toFixed(1);
            return;
        }
        options.onSizeChange(sizeInput.valueAsNumber);
        updateDimensions();
        updateCut();
    });
    shapeSection.append(shapeTitle, shapeList, sizeLabel, gridLabel);

    // Сечение
    const cutSection = document.createElement('section');

    const cutTitle = document.createElement('h3');
    const cutToggle = document.createElement('input');
    cutToggle.type = 'checkbox';
    const cutToggleLabel = document.createElement('label');
    cutToggleLabel.append(cutToggle, ' Сечение');
    cutTitle.append(cutToggleLabel);

    const cutBox = document.createElement('div');
    cutBox.classList.add('slider');

    const cutAxis = document.createElement('select');
    cutAxis.className = 'control-button';
    cutAxis.setAttribute('aria-label', 'Ось среза');
    for (const axis of ['x', 'y', 'z']) cutAxis.add(new Option('Ось ' + axis.toUpperCase(), axis));
    cutAxis.value = 'y';
    const cutLabel = document.createElement('div');
    cutLabel.classList.add('slider-label');
    const cutInput = document.createElement('input');
    cutInput.type = 'range';
    cutInput.min = '0';
    cutInput.max = '100';
    cutInput.value = '50';
    cutInput.setAttribute('aria-label', 'Высота среза');
    function updateCut() {
        cutAxis.disabled = cutInput.disabled = !cutToggle.checked;
        const length = cutInput.valueAsNumber * GRID.lengthX * GRID.cellSize;
        cutLabel.textContent = cutToggle.checked
            ? `${cutAxis.value.toUpperCase()}: ${cutInput.value} % (${Number(length.toFixed(3))} см)` : 'Срез выключен';
    }
    function applyCut() {
        updateCut();
        options.onCutChange(cutToggle.checked ? cutInput.valueAsNumber : 100, cutAxis.value as keyof Point3D);
    }
    updateCut();
    cutInput.addEventListener('input', applyCut);
    cutToggle.addEventListener('change', applyCut);
    cutAxis.addEventListener('change', applyCut);

    function button(label: string, action: () => void) {
        const element = document.createElement('button');
        element.textContent = label;
        element.className = 'control-button';
        element.addEventListener('click', action);
        return element;
    }

    cutBox.append(cutAxis, cutLabel, cutInput);
    cutSection.append(cutTitle, cutBox, button('Сбросить вид', options.onResetView));

    const display = document.createElement('section');
    const displayTitle = document.createElement('h3');
    displayTitle.textContent = 'Отображение';
    display.append(displayTitle);
    function toggle(label: string, change: (checked: boolean) => void) {
        const row = document.createElement('label');
        row.className = 'display-option';
        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.checked = true;
        checkbox.addEventListener('change', () => change(checkbox.checked));
        row.append(checkbox, label);
        display.append(row);
    }
    toggle('Сетка', options.onGridChange);
    toggle('Освещение от камеры', options.onLightingChange);
    toggle('Метки источников', options.onMarkersChange);
    toggle('Цветовая шкала', options.onLegendChange);

    const checkSection = document.createElement('section');
    const speedLabel = document.createElement('label');
    speedLabel.className = 'slider-label';
    speedLabel.textContent = 'Модельное время за 1 с (до)';
    const speed = document.createElement('select');
    speed.className = 'control-button';
    for (const [value, label] of [[0.1, '0,1 с'], [1, '1 с'], [5, '5 с'], [10, '10 с'],
        [60, '1 мин'], [3600, '1 ч']] as const) {
        speed.add(new Option(label, String(value)));
    }
    speed.value = '1';
    speed.addEventListener('change', () => options.onSpeedChange(Number(speed.value)));
    speedLabel.append(speed);
    const playButton = button('Пуск', options.onPlay);
    const pauseButton = button('Пауза', options.onPause);
    pauseButton.disabled = true;
    const stepButton = button('Шаг', options.onStep);
    stepButton.title = 'Продвинуть модель на 0,1 с';
    const resetButton = button('Сброс', options.onReset);
    const stepControls = document.createElement('div');
    stepControls.className = 'button-row';
    stepControls.append(stepButton, resetButton);
    const duration = document.createElement('label');
    duration.className = 'slider-label';
    duration.textContent = 'Интервал проверки, с';
    const interval = document.createElement('input');
    interval.type = 'number';
    interval.className = 'control-button';
    interval.min = '0.01';
    interval.step = '0.01';
    interval.required = true;
    interval.value = '1';
    duration.append(interval);
    const checkButton = button('Проверить', () => {
        if (interval.reportValidity()) options.onCheck(interval.valueAsNumber);
    });
    checkButton.title = 'Продолжить расчёт на заданное время и остановиться';
    checkSection.className = 'check-section';
    let failed = false;

    const stopwatchSection = document.createElement('div');
    stopwatchSection.style.margin = '10px 0';
    const stopwatchLabel = document.createElement('div');
    stopwatchLabel.classList.add('slider-label');
    stopwatchLabel.textContent = 'Время симуляции';
    const stopwatchValue = document.createElement('div');
    stopwatchValue.textContent = '00:00.00';
    stopwatchValue.style.fontSize = '1.35rem';
    stopwatchValue.style.fontVariantNumeric = 'tabular-nums';
    stopwatchValue.style.fontWeight = '600';
    const stepLabel = document.createElement('small');
    stepLabel.textContent = 'Шаг 0,1 с';
    stopwatchSection.append(stopwatchLabel, stopwatchValue, stepLabel);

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

    checkSection.append(speedLabel, stepControls, duration, checkButton, checkStatus);

    // сборка
    element.append(pointsSection, ambientSection, physicsSection, shapeSection, cutSection, checkSection, display);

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

    let time = 0;
    const counters = new Map<HeatPoint, HTMLElement>();
    function updateCounters() {
        for (const [point, counter] of counters) {
            const left = remainingTime(point, time);
            counter.textContent = left > 1e-9 ? `Осталось ${left.toFixed(1)} с` : 'Завершён';
        }
    }

    return {
        closeDraft,
        element,
        topbar,
        toggleButton,
        setActiveShape(shape) {
            for (const [id, button] of buttons) {
                button.classList.toggle('active', id === shape);
            }
        },

        setHeatPoints(points, selectedIds) {
            counters.clear();
            pointList.replaceChildren();

            if (points.length === 0) {
                pointList.append(emptyText);
                return;
            }

            for (const point of points) {
                const row = document.createElement('div');
                row.classList.add('button-row');

                const button = document.createElement('button');
                button.textContent = `${point.name}: ${point.temperature} °C, R = ${Number((point.radius * GRID.cellSize * 100).toFixed(4))} см`;
                button.style.borderLeft = '4px solid ' + point.color;
                button.title = `${sceneCoordinates(point.position)}, ${point.duration} с`;
                const counter = document.createElement('small');
                counters.set(point, counter);
                button.append(counter);
                button.classList.add('control-button');
                button.classList.toggle('active', selectedIds.has(point.id));
                button.addEventListener('click', () => options.onHeatPointToggle(point.id));

                const removeButton = document.createElement('button');
                removeButton.textContent = '✕';
                removeButton.disabled = failed;
                removeButton.title = 'Удалить точку';
                removeButton.classList.add('control-button');
                removeButton.style.flex = '0 0 auto';
                removeButton.addEventListener('click', () => options.onHeatPointRemove(point.id));

                row.append(button, removeButton);
                pointList.append(row);
            }
            updateCounters();
        },

        setPickedPosition(picked) {
            picking = false;
            position = picked;
            updateMenu();
        },

        setCheckStatus(text) {
            checkStatus.textContent = text;
            pointError.textContent = menuOpen && text.startsWith('Ошибка') ? text : '';
        },

        showDestructionWarning(text, melting) {
            warningTitle.textContent = melting ? 'Плавление материала' : 'Разрушение материала';
            warningText.textContent = text;
            warningOverlay.style.display = 'flex';
            warningClose.focus();
        },

        setStopwatch(seconds, step = 0.1) {
            stepLabel.textContent = `Шаг ${step.toLocaleString('ru-RU', { maximumFractionDigits: 4 })} с`;
            time = seconds;
            updateCounters();
            const ticks = Math.round(seconds * 100);
            const parts = [Math.floor(ticks / 6000) % 60, Math.floor(ticks / 100) % 60];
            if (ticks >= 360000) parts.unshift(Math.floor(ticks / 360000));
            stopwatchValue.textContent = parts.map(n => String(n).padStart(2, '0')).join(':') + '.' + String(ticks % 100).padStart(2, '0');
        },

        setFailed(value) {
            failed = value;
            addButton.disabled = value;
            playButton.disabled = value;
            checkButton.disabled = stepButton.disabled = value;
        },

        setRunning(running) {
            playButton.disabled = running || failed;
            checkButton.disabled = stepButton.disabled = running || failed;
            pauseButton.disabled = !running;
            playButton.classList.toggle('active', running);
        },
    };
}