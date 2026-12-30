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
    const graph = section('Температура ячейки, °C');
    const chart = document.createElement('canvas');
    chart.width = 560;
    chart.height = 256;
    chart.setAttribute('aria-label', 'Температура выбранной ячейки по модельному времени');
    graph.append(chart);
    const history: { time: number; temp: number }[] = [];

    function drawHistory() {
        if (!graph.open || !history.length) return;
        const ctx = chart.getContext('2d')!;
        const first = history[0];
        const last = history[history.length - 1];
        const values = history.map(p => p.temp);
        const low = Math.min(...values);
        const high = Math.max(...values);
        const colors = getComputedStyle(element);
        ctx.clearRect(0, 0, chart.width, chart.height);
        ctx.fillStyle = colors.color;
        ctx.font = '22px system-ui';
        ctx.textAlign = 'right';
        ctx.fillText(high.toFixed(2), 90, high === low ? 111 : 26);
        if (high !== low) ctx.fillText(low.toFixed(2), 90, 202);
        ctx.fillText(last.time.toFixed(2) + ' с', 552, 244);
        ctx.textAlign = 'left';
        if (first.time !== last.time) ctx.fillText(first.time.toFixed(2) + ' с', 104, 244);
        ctx.strokeStyle = colors.getPropertyValue('--panel-border');
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(100, 8);
        ctx.lineTo(100, 212);
        ctx.lineTo(552, 212);
        ctx.stroke();
        ctx.strokeStyle = ctx.fillStyle = colors.getPropertyValue('--range-accent');
        ctx.lineWidth = 4;
        ctx.beginPath();
        let x = 0, y = 0;
        let firstPoint = true;
        for (const sample of history) {
            x = 104 + 444 * (sample.time - first.time) / (last.time - first.time || 1);
            y = high === low ? 104 : 194 - 176 * (sample.temp - low) / (high - low);
            if (firstPoint) {
                ctx.moveTo(x, y);
                firstPoint = false;
            } else {
                ctx.lineTo(x, y);
            }
        }
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(x, y, 6, 0, 2 * Math.PI);
        ctx.fill();
    }

    graph.addEventListener('toggle', drawHistory);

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
        for (const section of element.querySelectorAll('details')) {
            section.hidden = false;
        }
        const { physics, cell } = report;
        experiment.hidden = body.hidden = false;
        material.textContent = MATERIALS.find(([id]) => id === physics.materialId)![1];
        environment.textContent = ENVIRONMENTS.find(([id]) => id === physics.environmentId)![1];
        initial.textContent = temperature(physics.initialTemp);
        ambient.textContent = temperature(physics.ambientTemp);
        size.textContent = `${Number((report.cellSize * 100).toFixed(3))} см`;
        count.textContent = String(report.solidCells);
        time.textContent = `${report.time.toFixed(2)} с`;
        min.textContent = temperature(report.minTemp);
        mean.textContent = temperature(report.meanTemp);
        max.textContent = temperature(report.maxTemp);

        hint.hidden = !!cell;
        cellInfo.hidden = properties.hidden = changes.hidden = graph.hidden = !cell;
        explanation.hidden = false;
        if (!cell) {
            hint.textContent = point ? 'Здесь нет ячейки тела.' : 'Нажмите на фигуру или срез, чтобы изучить ячейку.';
            return;
        }
        const last = history.at(-1);
        if (last && last.time >= report.time) history.pop();
        history.push({ time: report.time, temp: cell.temperature - KELVIN });
        if (history.length > 600) history.shift();
        drawHistory();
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
        history.length = 0;
        element.hidden = !element.hidden;
        toggle.classList.toggle('active', !element.hidden);
        toggle.setAttribute('aria-expanded', String(!element.hidden));
        localStorage.setItem('dormouse-education-open', String(!element.hidden));
        update();
    });

    return {
        element,
        toggle,
        update,
        drawHistory,
        reset() {
            history.length = 0;
            update();
        },
        selectPoint(value: Point3D | null) {
            history.length = 0;
            point = value;
            update();
        },
    };
}
