import { coordinates, ENVIRONMENTS, getEducationReport, KELVIN, MATERIALS, type Point3D } from '../data/data';

function temperature(kelvin: number) {
    return `${(kelvin - KELVIN).toFixed(2)} °C`;
}

export function createEducationPanel() {
    const toggle = document.createElement('button');
    toggle.className = 'control-button';
    toggle.textContent = 'Учебный режим';
    toggle.setAttribute('aria-expanded', 'false');

    const element = document.createElement('aside');
    element.className = 'education';
    element.hidden = true;
    element.setAttribute('aria-label', 'Учебный режим');

    function section(title: string, open = true) {
        const details = document.createElement('details');
        const summary = document.createElement('summary');
        summary.textContent = title;
        details.open = open;
        details.append(summary);
        element.append(details);
        return details;
    }

    function field(parent: HTMLElement, label: string) {
        const row = document.createElement('div');
        row.className = 'reading';
        const value = document.createElement('span');
        row.append(label, value);
        parent.append(row);
        return value;
    }

    const experiment = section('Условия опыта');
    const material = field(experiment, 'Материал');
    const environment = field(experiment, 'Среда');
    const initial = field(experiment, 'Тело в начале опыта');
    const ambient = field(experiment, 'Окружение');
    const size = field(experiment, 'Ребро ячейки');
    const count = field(experiment, 'Ячеек тела');

    const body = section('Температура тела');
    const time = field(body, 'Время');
    const min = field(body, 'Минимальная');
    const mean = field(body, 'Средняя');
    const max = field(body, 'Максимальная');

    const hint = document.createElement('p');
    hint.className = 'hint';
    element.append(hint);
    const cellInfo = section('Выбранная ячейка');
    const center = field(cellInfo, 'Центр');
    const pointTemp = field(cellInfo, 'В точке');
    const cellTemp = field(cellInfo, 'В ячейке');
    const faces = field(cellInfo, 'Открытых граней');
    const properties = section('Физические свойства', false);
    const conductivity = field(properties, 'Теплопроводность λ');
    const diffusivity = field(properties, 'Температуропроводность a');
    const convection = field(properties, 'Конвекция');
    const radiation = field(properties, 'Излучение');
    const rayleigh = field(properties, 'Число Рэлея');
    const nusselt = field(properties, 'Число Нуссельта');

    const changes = section('Изменение температуры');
    changes.className = 'contributions';
    const interval = field(changes, 'Интервал');
    const contributions = [
        field(changes, 'Теплопроводность'),
        field(changes, 'Конвекция'),
        field(changes, 'Излучение'),
        field(changes, 'Источник'),
        field(changes, 'Итого'),
    ];
    const explanation = section('Как меняется температура?', false);
    const formula = document.createElement('p');
    formula.textContent = 'T₂ = T₁ + ΔT. За интервал складываются изменения температуры от соседних ' +
        'ячеек, конвекции, излучения и источника. Плюс означает нагрев, минус — охлаждение.';
    const note = document.createElement('p');
    note.textContent = 'Пока источник удерживает температуру ячейки, учитывается только его вклад. ' +
        'В вакууме нет конвекции. Температура в точке интерполируется по соседним ячейкам, ' +
        'для расчёта вкладов выбрана ячейка с наибольшим весом.';
    const step = document.createElement('p');
    step.textContent = 'Для одного подшага без источника ΔT = (a·Δt/l²) · [Σ(Tс − T) + N·h·l/λ · (Tср − T)]. ' +
        'Tс — температуры соседей, Tср — температура среды, l — ребро ячейки, N — число открытых граней. ' +
        'Коэффициент h складывается из коэффициентов конвекции и излучения. В таблице приведена сумма по всем подшагам.';
    explanation.append(formula, step, note);

    function showChanges(change: SimulatorCellReport['change']) {
        const values = [change.conduction, change.convection, change.radiation, change.source];
        values.push(values.reduce((sum, value) => sum + value, 0));
        const max = Math.max(...values.map(Math.abs));
        values.forEach((value, i) => {
            const output = contributions[i];
            const amount = Math.abs(value) < 0.001 && value !== 0 ? value.toExponential(2) : value.toFixed(3);
            output.textContent = `${value > 0 ? '+' : ''}${amount} К`;
            const bar = value < 0 ? '#408add' : '#e86644';
            output.style.background = max && value
                ? `linear-gradient(${bar}, ${bar}) ${value < 0 ? 'right' : 'left'} bottom / ${Math.abs(value) / max * 100}% 2px no-repeat`
                : '';
        });
    }

    let point: Point3D | null = null;

    function update() {
        if (element.hidden) return;
        let report: SimulatorEducationReport;
        try {
            report = getEducationReport(point);
        } catch (error) {
            hint.textContent = `Ошибка отчёта: ${error}`;
            hint.hidden = false;
            for (const section of element.querySelectorAll('details')) section.hidden = true;
            return;
        }
        const { physics, cell } = report;
        experiment.hidden = body.hidden = false;
        material.textContent = MATERIALS.find(([id]) => id === physics.materialId)![1];
        environment.textContent = ENVIRONMENTS.find(([id]) => id === physics.environmentId)![1];
        initial.textContent = temperature(physics.initialTemp);
        ambient.textContent = temperature(physics.ambientTemp);
        size.textContent = `${report.cellSize * 100} см`;
        count.textContent = String(report.solidCells);
        time.textContent = `${report.time.toFixed(2)} с`;
        min.textContent = temperature(report.minTemp);
        mean.textContent = temperature(report.meanTemp);
        max.textContent = temperature(report.maxTemp);

        hint.hidden = !!cell;
        cellInfo.hidden = properties.hidden = changes.hidden = !cell;
        explanation.hidden = false;
        if (!cell) {
            hint.textContent = point ? 'Здесь нет ячейки тела.' : 'Нажмите на фигуру или срез, чтобы изучить ячейку.';
            return;
        }
        interval.textContent = `${report.intervalStart.toFixed(2)} – ${report.time.toFixed(2)} с`;
        showChanges(cell.change);
        center.textContent = coordinates(cell.center);
        pointTemp.textContent = temperature(cell.pointTemperature);
        cellTemp.textContent = temperature(cell.temperature);
        faces.textContent = String(cell.exposedFaces);
        conductivity.textContent = `${cell.conductivity.toPrecision(4)} Вт/(м·К)`;
        diffusivity.textContent = `${cell.diffusivity.toExponential(3)} м²/с`;
        convection.textContent = `${cell.hConvection.toFixed(3)} Вт/(м²·К)`;
        radiation.textContent = `${cell.hRadiation.toFixed(3)} Вт/(м²·К)`;
        rayleigh.textContent = cell.rayleigh?.toPrecision(4) ?? 'Не применяется';
        nusselt.textContent = cell.nusselt?.toPrecision(4) ?? 'Не применяется';
    }

    toggle.addEventListener('click', () => {
        element.hidden = !element.hidden;
        toggle.classList.toggle('active', !element.hidden);
        toggle.setAttribute('aria-expanded', String(!element.hidden));
        update();
    });

    return {
        element,
        toggle,
        update,
        selectPoint(value: Point3D | null) {
            point = value;
            update();
        },
    };
}
