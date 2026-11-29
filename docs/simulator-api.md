# Вызовы Simulator из фронтенда

После запуска Go-модуля WebAssembly в браузере появляется глобальный объект `Simulator`. Его методы синхронны. Для первого чтения температур вызовите `init`, затем `setPhysicsParams`, затем `getGridView`. Температуры передаются в кельвинах (K = °C + 273,15), расстояния в метрах, время в секундах.

Методы возвращают `{ ok: true }` для команд, `{ ok: true, data: ... }` для результатов и `{ ok: false, error: "..." }` при ошибке. В примерах ниже функция `unwrap` проверяет ответ и извлекает результат.

```js
function unwrap(response) {
  if (!response.ok) throw new Error(response.error);
  return response.data;
}
```

## Геометрия и физические параметры

### `init(shape)`

Задаёт или заменяет геометрию и переводит движок в состояние `Ready`. В состоянии `Running` возвращает ошибку.

```js
unwrap(Simulator.init({
  grid: {
    lengthX: 2,
    lengthY: 2,
    lengthZ: 2,
    cellSize: 0.01
  },
  solidMask: [1, 1, 1, 1, 1, 1, 1, 1]
}));
```

`lengthX`, `lengthY`, `lengthZ` — положительные целые числа ячеек по осям. `cellSize` — положительная длина ребра ячейки в метрах. Пример задаёт куб с ребром 2 см.

`solidMask` содержит по одному байту на ячейку, всего `lengthX * lengthY * lengthZ` элементов. Значение 0 обозначает среду, 1 — тело. Индекс ячейки равен `x + lengthX * (y + lengthY * z)`, где координаты ячейки отсчитываются от нуля. Если маску создал фронтенд в виде `Uint8Array`, передайте `solidMask: Array.from(mask)`, чтобы мост получил JSON-массив.

### `setPhysicsParams(params)`

Заполняет ячейки тела и среды начальными температурами, обнуляет время, очищает событие разрушения и устанавливает состояние `Ready`. Вызов доступен в состояниях `Ready` и `MaterialFailed`.

```js
unwrap(Simulator.setPhysicsParams({
  materialId: "aluminum",
  environmentId: "air",
  initialTemp: 293.15,
  ambientTemp: 283.15
}));
```

| Поле | Допустимые значения |
| --- | --- |
| `materialId` | `aluminum`, `copper`, `iron`, `nickel`, `platinum`, `gold`, `silver`, `lead`, `magnesium`, `zinc`, `glass`, `concrete`, `granite` |
| `environmentId` | `air` или `vacuum` |
| `initialTemp` | Начальная температура тела, строго больше 0 K |
| `ambientTemp` | Температура окружающей среды, строго больше 0 K |

## Источники тепла и управление расчётом

### `addHeatPoint(point)`

Регистрирует источник с фиксированной температурой. Возвращает целочисленный ID для последующего удаления. Первый ID равен 0. Добавление и удаление доступны в состояниях `Ready` и `Running`.

```js
const heatPointId = unwrap(Simulator.addHeatPoint({
  position: { x: 0.005, y: 0.005, z: 0.005 },
  targetTemp: 373.15,
  radius: 0.01,
  duration: 5
}));
```

`position.x`, `position.y`, `position.z` задают координаты центра источника в метрах от начала сетки. В примере это центр первой ячейки. `targetTemp` — температура источника в кельвинах, строго больше нуля. `radius` — радиус в метрах, как минимум `grid.cellSize`. `duration` — длительность действия в секундах, строго больше нуля.

### `removeHeatPoint(id)`

Удаляет источник по целому ID, который вернул `addHeatPoint`. При неизвестном ID возвращает ошибку.

```js
unwrap(Simulator.removeHeatPoint(heatPointId));
```

### `simulateNext(seconds)`

После вызовов `init()` и `setPhysicsParams()` метод продвигает модель на `seconds` секунд. Аргумент должен быть положительным конечным числом. Движок автоматически разбивает интервал на устойчивые шаги.

Если весь интервал пройден, `unwrap` возвращает `null`. Если ячейка достигает предельной температуры материала, симуляция останавливается на этом шаге, а `unwrap` возвращает событие. Его поля описаны в разделе `getFailure()`.

```js
const failure = unwrap(Simulator.simulateNext(0.25));
if (failure !== null) {
  console.log(failure.kind, failure.position, failure.temperature);
}
```

### `reset()`

```js
unwrap(Simulator.reset());
```

После настройки геометрии и физики возвращает начальные температуры тела и среды, обнуляет время, удаляет источники и событие разрушения. Геометрия, материал и среда сохраняются. Состояние становится `Ready`, нумерация источников снова начинается с 0.

## Чтение состояния и температур

### `getState()`

```js
const state = unwrap(Simulator.getState());
```

Возвращает число. Значения ниже соответствуют перечислению движка.

| Код | Состояние | Значение |
| --- | --- | --- |
| 0 | `Uninitialized` | Геометрия ещё не задана |
| 1 | `Ready` | Геометрия задана. Для первого чтения температур требуется также вызвать `setPhysicsParams` |
| 2 | `Running` | Выполнен хотя бы один шаг расчёта |
| 3 | `MaterialFailed` | Ячейка достигла предельной температуры материала |

### `getTime()`

```js
const seconds = unwrap(Simulator.getTime());
```

Возвращает текущее модельное время в секундах. После `setPhysicsParams` или `reset` оно равно 0.

### `getFailure()`

```js
const event = unwrap(Simulator.getFailure());
```

Возвращает `null`, пока событие отсутствует. Объект события содержит `kind` (`"melt"` — плавление, `"destroy"` — разрушение), `materialId`, координаты `position.x`, `position.y`, `position.z` в метрах, температуру `temperature` в кельвинах и модельное время `time` в секундах.

### `getGridView()`

Возвращает полный снимок после настройки физических параметров.

```js
const view = unwrap(Simulator.getGridView());
const { lengthX, lengthY, lengthZ, cellSize } = view.grid;
const temperatures = view.data;
const mask = Uint8Array.from(atob(view.solidMask), ch => ch.charCodeAt(0));
```

`data` — массив температур в кельвинах для всех ячеек, включая среду. Порядок совпадает с маской в `init`. В ответах Go кодирует байтовую маску `solidMask` строкой Base64. После декодирования число байтов равно числу температур.

### `getRenderSnapshot(stride)`

```js
const snapshot = unwrap(Simulator.getRenderSnapshot(2));
```

`stride` — положительный целый шаг выборки по каждой оси. При шаге 1 возвращаются все ячейки, при шаге 2 берутся индексы 0, 2, 4 и далее по каждой оси. Для куба 2 × 2 × 2 из примера шаг 2 даст одну ячейку.

Результат содержит исходную сетку `sourceGrid` с полями `lengthX`, `lengthY`, `lengthZ`, `cellSize`, использованный `stride`, массив температур `data` в кельвинах и маску выборки `solidMask` в Base64. Размер выборки по каждой оси равен `Math.ceil(длинаОси / stride)`. Первым меняется индекс X, затем Y, затем Z.

### `getPoint(position)`

```js
const point = unwrap(Simulator.getPoint({ x: 0.005, y: 0.005, z: 0.005 }));
if (point.ok) console.log(point.temperature);
```

`x`, `y`, `z` — координаты в метрах. Для каждой оси допустим диапазон от 0 включительно до `числоЯчеек * cellSize` исключительно. Движок интерполирует температуру между центрами соседних ячеек, включая ячейки среды.

Внешний `ok` относится к вызову моста, внутренний `point.ok` — к наличию температуры. Если поле температур ещё не создано или точка лежит за пределами сетки, успешный вызов вернёт `data: { ok: false, temperature: 0 }`. Используйте температуру только при `point.ok === true`.
