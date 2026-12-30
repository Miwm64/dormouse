import { DIMENSIONS, makeGrid, makeMask, SHAPES, type Shape } from '../data/shapes';
import {
    GRID, remainingTime, sceneCoordinates, solidCellCount,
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
    sourcesElement: HTMLElement;
    setActiveShape(shape: Shape): void;
    setHeatPoints(points: HeatPoint[], selectedIds: Set<number>): void;
    setPickedPosition(position: Point3D): void;
    setCheckStatus(text: string): void;
    showDestructionWarning(text: string, melting: boolean): void;
    closeDraft(): void;
    setFailed(failed: boolean): void;
    setRunning(running: boolean): void;
    setStopwatch(seconds: number, step?: number): void;
    showWarning(text: string): void;
    confirm(text: string): Promise<boolean>;
};

export function createPanel(options: {
    onGeometryChange: (shape: Shape, grid: SimulatorGridSpec) => boolean | Promise<boolean>;
    onInitialChange: (celsius: number) => void;
    onAmbientChange: (celsius: number) => void;
    onPhysicsChange: (materialId: MaterialId, environmentId: EnvironmentId) => void;
    onHeatPointToggle: (id: number) => void;
    onHeatPointSave: (params: HeatPointParams) => boolean;
    onAddHeatPoint: () => void;
    onHeatPointRemove: (id: number) => void;
    onPickStart: () => void;
    onPickCancel: () => void;
    onDraftChange: (draft: HeatPointDraft | null) => void;
    onCutChange: (cuts: { x: number | null; y: number | null; z: number | null }) => void;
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

    const sourcesElement = document.createElement('aside');
    sourcesElement.classList.add('sources-panel');

    const sourcesHeader = document.createElement('header');
    sourcesHeader.className = 'sources-header';

    const sourcesTitle = document.createElement('span');
    sourcesTitle.textContent = 'Источники нагрева';

    const sourcesToggle = document.createElement('button');
    sourcesToggle.type = 'button';
    sourcesToggle.className = 'sources-toggle';
    sourcesToggle.textContent = '−';
    sourcesToggle.title = 'Свернуть источники';
    sourcesToggle.setAttribute('aria-expanded', 'true');

    sourcesHeader.append(sourcesTitle, sourcesToggle);

    const sourcesContent = document.createElement('div');
    sourcesContent.className = 'sources-content';

    sourcesElement.append(sourcesHeader, sourcesContent);

    sourcesToggle.addEventListener('click', () => {
        const collapsed = sourcesElement.classList.toggle('collapsed');
        sourcesToggle.textContent = collapsed ? '+' : '−';
        sourcesToggle.title = collapsed ? 'Развернуть источники' : 'Свернуть источники';
        sourcesToggle.setAttribute('aria-expanded', String(!collapsed));
    });

    let dragStartX = 0;
    let dragStartY = 0;
    let panelStartLeft = 0;
    let panelStartTop = 0;

    sourcesHeader.addEventListener('pointerdown', (event) => {
        if (event.button !== 0 || !event.isPrimary) return;
        if ((event.target as HTMLElement).closest('button')) return;

        event.preventDefault();

        const parent = sourcesElement.parentElement;
        if (!parent) return;

        const rect = sourcesElement.getBoundingClientRect();
        const parentRect = parent.getBoundingClientRect();

        dragStartX = event.clientX;
        dragStartY = event.clientY;
        panelStartLeft = rect.left - parentRect.left;
        panelStartTop = rect.top - parentRect.top;

        sourcesElement.style.left = `${panelStartLeft}px`;
        sourcesElement.style.right = 'auto';

        sourcesHeader.setPointerCapture(event.pointerId);
        sourcesElement.classList.add('dragging');
    });

    sourcesHeader.addEventListener('pointermove', (event) => {
        if (!sourcesHeader.hasPointerCapture(event.pointerId)) return;

        const parent = sourcesElement.parentElement;
        if (!parent) return;

        const maxLeft = parent.clientWidth - sourcesElement.offsetWidth;
        const maxTop = parent.clientHeight - sourcesHeader.offsetHeight;

        const left = Math.max(0, Math.min(
            maxLeft,
            panelStartLeft + event.clientX - dragStartX
        ));

        const top = Math.max(0, Math.min(
            maxTop,
            panelStartTop + event.clientY - dragStartY
        ));

        sourcesElement.style.left = `${left}px`;
        sourcesElement.style.top = `${top}px`;
    });

    sourcesHeader.addEventListener('pointerup', () => {
        sourcesElement.classList.remove('dragging');
    });

    sourcesHeader.addEventListener('lostpointercapture', () => {
        sourcesElement.classList.remove('dragging');
    });

    // Верхняя панель: название, секундомер и управление симуляцией.
    const topbar = document.createElement('header');
    topbar.classList.add('topbar');

    const brand = document.createElement('button');
    brand.className = 'brand';
    brand.textContent = 'Dormouse';
    const message = document.createElement('span');
    message.className = 'brand-message';
    message.hidden = true;
    message.textContent = 'Тише! Я в режиме энергосбережения… zZz';
    let clicks = 0;
    let timer: number | undefined;
    brand.addEventListener('click', () => {
        window.clearTimeout(timer);
        if (++clicks === 5) message.hidden = false;
        timer = window.setTimeout(() => {
            clicks = 0;
            message.hidden = true;
        }, message.hidden ? 1200 : 4000);
    });
    brand.append(message);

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
    const content = document.createElement('div');
    content.className = 'panel-content';
    content.append(headingRow);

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

    const nameLabel = document.createElement('label');
    nameLabel.className = 'slider-label';
    nameLabel.textContent = 'Название точки';

    const nameInput = document.createElement('input');
    nameInput.type = 'text';
    nameInput.className = 'control-button';
    nameInput.placeholder = 'Например, Нагрев слева';
    nameInput.maxLength = 40;
    nameInput.value = '';

    nameLabel.append(nameInput);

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

    menu.append(menuTitle, nameLabel, temperatureBox, radiusBox, durationLabel, colorLabel, positionText, pointError, buttonRow);
    pointsSection.append(pointsTitle, pointList, addButton, menu);
    sourcesContent.append(pointsSection);


    // функционал меню
    let menuOpen = false;
    let picking = false; // ждём клика по фигуре
    let position: Point3D | null = null; // выбранная позиция

    function updateMenu() {
        menu.classList.toggle('open', menuOpen);
        addButton.hidden = menuOpen;

        positionText.textContent = picking
        ? 'Кликните по фигуре, чтобы задать положение источника'
        : position
            ? `Позиция: ${sceneCoordinates(position)}`
            : 'Точка на фигуре не выбрана';
        saveButton.disabled = !position;

        options.onDraftChange(
            menuOpen
                ? {
                    name: nameInput.value.trim(),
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
        nameInput.value = '';
        options.onAddHeatPoint();
        pointError.textContent = '';

        menuOpen = true;
        position = null;
        picking = true;

        options.onPickStart();
        updateMenu();
    });

    saveButton.addEventListener('click', () => {
        if (!position || !durationInput.reportValidity()) return;
        if (options.onHeatPointSave({
            name: nameInput.value.trim(),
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

    function makeCollapsible(section: HTMLElement, title: string, body: HTMLElement, initiallyCollapsed = false) {
        const header = document.createElement('header');
        header.className = 'sources-header';

        const label = document.createElement('span');
        label.textContent = title;

        const toggle = document.createElement('button');
        toggle.type = 'button';
        toggle.className = 'sources-toggle';
        toggle.textContent = initiallyCollapsed ? '+' : '−';
        toggle.title = initiallyCollapsed ? `Развернуть ${title.toLowerCase()}` : `Свернуть ${title.toLowerCase()}`;

        body.hidden = initiallyCollapsed;
        toggle.setAttribute('aria-expanded', String(!initiallyCollapsed));

        toggle.addEventListener('click', () => {
            const collapsed = body.hidden;
            body.hidden = !collapsed;
            toggle.textContent = collapsed ? '−' : '+';
            toggle.title = collapsed ? `Свернуть ${title.toLowerCase()}` : `Развернуть ${title.toLowerCase()}`;
            toggle.setAttribute('aria-expanded', String(collapsed));
        });

        header.append(label, toggle);
        section.append(header, body);
    }

    //форма фигуры

    const shapeSection = document.createElement('section');

    const shapeContent = document.createElement('div');
    shapeContent.className = 'shape-content';

    const shapeList = document.createElement('div');
    shapeList.classList.add('shape-list');

    const buttons = new Map<Shape, HTMLButtonElement>();
    for (const { id, label } of SHAPES) {
        const button = document.createElement('button');
        button.textContent = label;
        button.classList.add('control-button');
        button.addEventListener('click', async () => {
            if (id === activeShape) return;
            await applyGeometry(id, makeGrid(dimensions(id), saved.get(id)?.resolution ?? resolution));
        });
        shapeList.appendChild(button);
        buttons.set(id, button);
    }

    let activeShape: Shape;
    let resolution = GRID.lengthX;
    const defaultResolution = GRID.lengthX;
    const saved = new Map<Shape, { sizes: number[]; resolution: number }>();
    const dimensions = (shape: Shape) => saved.get(shape)?.sizes ?? DIMENSIONS[shape].map(() => 20);
    const geometry = document.createElement('form');
    geometry.className = 'geometry';
    const fields = document.createElement('div');
    fields.className = 'dimensions';

    shapeContent.append(shapeList, geometry);
    makeCollapsible(shapeSection, 'Форма', shapeContent);

    function numberField(parent: HTMLElement, title: string, value: number, min: number, step: number) {
        const label = document.createElement('label');
        label.className = 'slider-label';
        label.textContent = title;
        const input = document.createElement('input');
        input.type = 'number';
        input.className = 'control-button';
        input.min = String(min);
        input.step = String(step);
        input.required = true;
        input.valueAsNumber = value;
        label.append(input);
        parent.append(label);
        return input;
    }

    geometry.append(fields);
    const count = numberField(geometry, 'Дискретизация', resolution, 1, 1);
    const help = document.createElement('div');
    help.className = 'hint';
    help.textContent = 'Число ячеек вдоль самой длинной стороны. Чем мельче сетка, тем дольше расчёт.';

    async function applyGeometry(shape: Shape, grid: SimulatorGridSpec) {
        const { lengthX, lengthY, lengthZ } = grid;
        const axes = [lengthX, lengthY, lengthZ];
        const warnings = [];
        if (Math.max(...axes) < 4 || Math.min(...axes) === 1) {
            warnings.push('Грубая сетка может исказить форму тела и распределение температуры.');
        }
        if (Math.max(...axes) > 40) {
            warnings.push('Высокая дискретизация требует больше памяти. Расчёт может замедлиться или привести к зависанию вкладки.');
        }
        if (warnings.length) {
            const total = (lengthX * lengthY * lengthZ).toLocaleString('ru-RU');
            const message = `Сетка ${axes.join(' × ')}. Всего ячеек — ${total}.\n\n${warnings.join('\n')}\n\nПрименить сетку?`;
            if (!await confirm(message)) return false;
        }
        return options.onGeometryChange(shape, grid);
    }

    const gridLabel = document.createElement('div');
    gridLabel.className = 'hint grid-info';
    const apply = document.createElement('button');
    apply.className = 'control-button';
    apply.textContent = 'Применить';
    const resetGeometry = document.createElement('button');
    resetGeometry.type = 'button';
    resetGeometry.className = 'control-button';
    resetGeometry.textContent = 'Сбросить параметры';

    const geometryButtons = document.createElement('div');
    geometryButtons.className = 'button-row';
    geometryButtons.append(apply, resetGeometry);

    geometry.append(help, gridLabel, geometryButtons);

    let sizeInputs: HTMLInputElement[] = [];
    function previewGrid() {
        apply.disabled = true;
        if (!geometry.checkValidity() || !Number.isSafeInteger(count.valueAsNumber)) {
            gridLabel.textContent = 'Укажите размеры от 2 см и положительное целое число ячеек.';
            return;
        }
        const sizes = sizeInputs.map(input => input.valueAsNumber);
        const grid = makeGrid(sizes, count.valueAsNumber);
        const { lengthX, lengthY, lengthZ, cellSize } = grid;
        const axes = [lengthX, lengthY, lengthZ];
        const total = lengthX * lengthY * lengthZ;
        const unchanged = resolution === count.valueAsNumber && dimensions(activeShape).every((n, i) => n === sizes[i]);
        // При вводе большой сетки не выделяем память под её маску до подтверждения.
        let solid: number | undefined;
        if (unchanged) solid = solidCellCount();
        else if (activeShape === 'cube') solid = total;
        else if (total <= 40 ** 3) {
            solid = makeMask(activeShape, lengthX, lengthY, lengthZ).reduce((sum, cell) => sum + cell, 0);
        }
        const body = solid === undefined ? '' : ` В теле: ${solid}.`;
        const cm = (n: number) => Number((cellSize * 100 * n).toPrecision(5));
        gridLabel.textContent = `Сетка: ${axes.join(' × ')} = ${total} яч.${body}\n` +
            `Ребро ячейки: ${cm(1)} см.\nРазмеры по сетке (X × Y × Z): ${axes.map(cm).join(' × ')} см.`;
        apply.disabled = unchanged;
        return { sizes, grid };
    }

    geometry.addEventListener('input', previewGrid);
    geometry.addEventListener('submit', async (event) => {
        event.preventDefault();
        const preview = previewGrid();
        if (!preview || apply.disabled || !await applyGeometry(activeShape, preview.grid)) return;
        resolution = count.valueAsNumber;
        saved.set(activeShape, { sizes: preview.sizes, resolution });
        previewGrid();
    });

    resetGeometry.addEventListener('click', async () => {
        const sizes = DIMENSIONS[activeShape].map(() => 20);
        const grid = makeGrid(sizes, defaultResolution);
        const unchanged = resolution === defaultResolution && dimensions(activeShape).every((n, i) => n === sizes[i]);

        if (unchanged) return;

        if (!await applyGeometry(activeShape, grid)) return;

        resolution = defaultResolution;
        saved.delete(activeShape);

        sizeInputs.forEach((input, index) => {
            input.valueAsNumber = sizes[index];
        });

        count.valueAsNumber = defaultResolution;
        previewGrid();
    });


    function button(label: string, action: () => void) {
        const element = document.createElement('button');
        element.textContent = label;
        element.className = 'control-button';
        element.addEventListener('click', action);
        return element;
    }

    // Сечение сразу по нескольким осям
    const cutSection = document.createElement('section');

    const cutTitle = document.createElement('h3');
    cutTitle.textContent = 'Сечение';

    // null = ось выключена; 0..1 = доля среза
    const cuts: { x: number | null; y: number | null; z: number | null } = {
        x: null,
        y: null,
        z: null,
    };

    const cutLabelRefreshers: Array<() => void> = [];

    function applyCut() { options.onCutChange({ ...cuts }); }
    function resetCuts() {
        cuts.x = null;
        cuts.y = null;
        cuts.z = null;

        cutSection.querySelectorAll<HTMLInputElement>('.cut-axis-toggle')
            .forEach(input => {
                input.checked = false;
            });

        cutSection.querySelectorAll<HTMLInputElement>('.cut-axis-range')
            .forEach(input => {
                input.disabled = true;
            });

        for (const refresh of cutLabelRefreshers) refresh();

        applyCut();
    }

    function makeAxisRow(axis: 'x' | 'y' | 'z') {
        const row = document.createElement('div');
        row.className = 'cut-axis-row';

        const toggle = document.createElement('input');
        toggle.type = 'checkbox';
        toggle.className = 'cut-axis-toggle';
        toggle.id = `cut-axis-${axis}`;

        const name = document.createElement('label');
        name.className = 'cut-axis-name';
        name.htmlFor = toggle.id;
        name.textContent = axis.toUpperCase();

        const valueLabel = document.createElement('span');
        valueLabel.className = 'cut-axis-value';

        const input = document.createElement('input');
        input.type = 'range';
        input.min = '0';
        input.max = '100';
        input.value = '50';
        input.disabled = true;
        input.className = 'cut-axis-range';
        input.setAttribute('aria-label', `Срез по ${axis.toUpperCase()}`);

        function refreshLabel() {
            if (cuts[axis] === null) {
                valueLabel.textContent = 'выкл.';
                row.classList.remove('active');
                return;
            }
            row.classList.add('active');
            const cells = { x: GRID.lengthX, y: GRID.lengthY, z: GRID.lengthZ };
            const percent = Math.round(cuts[axis]! * 100);
            const length = cuts[axis]! * cells[axis] * GRID.cellSize * 100;
            valueLabel.textContent =
                `${percent}% · ${Number(length.toFixed(3))} см`;
        }

        cutLabelRefreshers.push(refreshLabel);

        toggle.addEventListener('change', () => {
            if (toggle.checked) {
                cuts[axis] = input.valueAsNumber / 100;
                input.disabled = false;
            } else {
                cuts[axis] = null;
                input.disabled = true;
            }
            refreshLabel();
            applyCut();
        });

        input.addEventListener('input', () => {
            if (cuts[axis] === null) return;
            cuts[axis] = input.valueAsNumber / 100;
            refreshLabel();
            applyCut();
        });

        refreshLabel();

        const head = document.createElement('div');
        head.className = 'cut-axis-head';
        head.append(toggle, name, valueLabel);

        row.append(head, input);
        return row;
    }

    cutSection.append(
        cutTitle,
        makeAxisRow('x'),
        makeAxisRow('y'),
        makeAxisRow('z'),
        button('Сбросить вид', () => {resetCuts(); options.onResetView();}),
    );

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
    const checkContent = document.createElement('div');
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
    resetButton.style.backgroundColor = '#b94a48';
    resetButton.style.borderColor = '#a33d3b';
    resetButton.style.color = '#ffffff';
    resetButton.title = 'Сбросить расчёт и вернуть начальное состояние';
    const stepControls = document.createElement('div');
    stepControls.className = 'button-row';
    stepControls.append(stepButton);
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
    topControls.append(stopwatchSection, playButton, pauseButton, resetButton);
    topbar.append(brand, appTitle, topControls);

    const checkStatus = document.createElement('div');
    checkStatus.classList.add('hint');
    checkStatus.style.marginTop = '8px';

    checkContent.append(speedLabel, stepControls, duration, checkButton, checkStatus);
    makeCollapsible(checkSection, 'Пошаговая симуляция', checkContent);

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

    function showWarning(text: string, title = 'Предупреждение') {
        warningTitle.textContent = title;
        warningText.textContent = text;
        warningOverlay.style.display = 'flex';
        warningClose.focus();
    }

    warningDialog.append(warningTitle, warningText, warningClose);
    warningOverlay.append(warningDialog);
    warningOverlay.addEventListener('click', (event) => {
        if (event.target === warningOverlay) warningOverlay.style.display = 'none';
    });
    document.body.append(warningOverlay);

    // Диалог подтверждения
    const confirmOverlay = document.createElement('div');
    confirmOverlay.classList.add('warning-overlay');

    const confirmDialog = document.createElement('div');
    confirmDialog.classList.add('warning-dialog');
    confirmDialog.setAttribute('role', 'alertdialog');
    confirmDialog.setAttribute('aria-modal', 'true');

    const confirmTitle = document.createElement('h3');
    confirmTitle.className = 'warning-title';
    confirmTitle.textContent = 'Подтверждение';

    const confirmText = document.createElement('p');
    confirmText.className = 'warning-text';

    const confirmButtons = document.createElement('div');
    confirmButtons.className = 'button-row';

    const confirmCancel = document.createElement('button');
    confirmCancel.type = 'button';
    confirmCancel.className = 'control-button';
    confirmCancel.textContent = 'Отмена';

    const confirmAccept = document.createElement('button');
    confirmAccept.type = 'button';
    confirmAccept.className = 'control-button';
    confirmAccept.textContent = 'Продолжить';

    confirmButtons.append(confirmAccept, confirmCancel);
    confirmDialog.append(confirmTitle, confirmText, confirmButtons);
    confirmOverlay.append(confirmDialog);
    document.body.append(confirmOverlay);

    let finishConfirmation: ((accepted: boolean) => void) | null = null;

    function closeConfirmation(accepted: boolean) {
        confirmOverlay.style.display = 'none';
        const finish = finishConfirmation;
        finishConfirmation = null;
        finish?.(accepted);
    }

    function confirm(text: string): Promise<boolean> {
        if (finishConfirmation) closeConfirmation(false);

        confirmText.textContent = text;
        confirmOverlay.style.display = 'flex';
        confirmAccept.focus();

        return new Promise(resolve => {
            finishConfirmation = resolve;
        });
    }

    confirmAccept.addEventListener('click', () => closeConfirmation(true));
    confirmCancel.addEventListener('click', () => closeConfirmation(false));

    confirmOverlay.addEventListener('click', event => {
        if (event.target === confirmOverlay) closeConfirmation(false);
    });
    // сборка
    content.append(ambientSection, physicsSection, shapeSection, cutSection, checkSection, display);

    const resizeHandle = document.createElement('div');
    resizeHandle.classList.add('panel-resize-handle');
    resizeHandle.setAttribute('role', 'separator');
    resizeHandle.setAttribute('aria-orientation', 'vertical');
    resizeHandle.setAttribute('aria-label', 'Изменить ширину панели');
    // Прокручивается только содержимое. Разделитель всегда доступен по всей высоте.
    element.append(resizeHandle, content);

    const toggleButton = document.createElement('button');
    toggleButton.classList.add('panel-toggle');
    toggleButton.title = 'Показать / скрыть панель';
    toggleButton.setAttribute('aria-expanded', 'true');
    toggleButton.textContent = '☰';
    toggleButton.setAttribute('aria-label', toggleButton.title);

    function collapsePanel(collapsed: boolean) {
        element.classList.toggle('collapsed', collapsed);
        content.inert = collapsed;
        toggleButton.setAttribute('aria-expanded', String(!collapsed));
    }
    toggleButton.addEventListener('click', () => collapsePanel(!content.inert));

    let resizeStartX = 0;
    let resizeStartWidth = 0;
    resizeHandle.addEventListener('pointerdown', (event) => {
        if (event.button !== 0 || !event.isPrimary) return;
        event.preventDefault();
        resizeHandle.setPointerCapture(event.pointerId);
        resizeStartX = event.clientX;
        resizeStartWidth = element.getBoundingClientRect().width;
        element.classList.add('resizing');
    });

    resizeHandle.addEventListener('pointermove', (event) => {
        if (!resizeHandle.hasPointerCapture(event.pointerId)) return;
        const width = resizeStartWidth + resizeStartX - event.clientX;
        collapsePanel(width <= 90);
        if (width > 90) element.style.setProperty('--panel-width', `${width}px`);
    });

    resizeHandle.addEventListener('lostpointercapture', () => {
        element.classList.remove('resizing');
    });

    let time = 0;
    let currentHeatPoints: HeatPoint[] = [];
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
        sourcesElement,
        topbar,
        toggleButton,
        setActiveShape(shape) {
            if (activeShape !== shape) {
                activeShape = shape;
                fields.replaceChildren();
                const sizes = dimensions(shape);
                sizeInputs = DIMENSIONS[shape].map((name, i) =>
                    numberField(fields, name + ', см', sizes[i], 2, 0.1));
                resolution = saved.get(shape)?.resolution ?? resolution;
                count.valueAsNumber = resolution;
                previewGrid();
            }
            for (const refresh of cutLabelRefreshers) refresh();
            radiusInput.max = String(Math.max(1, Math.max(GRID.lengthX, GRID.lengthY, GRID.lengthZ) / 2));
            radiusLabel.textContent = radiusText(radiusInput.valueAsNumber);
            for (const [id, button] of buttons) {
                button.classList.toggle('active', id === shape);
            }
        },

        setHeatPoints(points, selectedIds) {
            currentHeatPoints = [...points];
            const usedNames = new Set(points.map(point => point.name.trim().toLowerCase()));
            let nextNumber = 1;
            while (usedNames.has(`точка ${nextNumber}`)) {
                nextNumber++;
            }
            nameInput.placeholder = `По умолчанию: Точка ${nextNumber}`;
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

        showWarning(text) {
            showWarning(text);
        },
        
        confirm(text) {
            return confirm(text);
        },

        showDestructionWarning(text, melting) {
            showWarning(text, melting ? 'Плавление материала' : 'Разрушение материала');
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