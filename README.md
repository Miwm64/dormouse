# Dormouse

**Русский** · [<kbd>English</kbd>](README.en.md)

Dormouse — браузерный 3D-симулятор теплопереноса в твёрдых телах. Выберите материал, разместите источник тепла и откройте срез, чтобы увидеть, как прогревается тело изнутри.

Расчёты выполняются в браузере. Модуль на Go, скомпилированный в WebAssembly, учитывает теплопроводность, конвекцию и излучение.

**[Открыть симулятор](http://dormouse.miwm64.spb.ru/)** · [Отчёт проекта (PDF)](report.pdf) · [Исходники отчёта (LaTeX)](docs/report/src/)

## Структура проекта

| Каталог | Назначение |
| --- | --- |
| [`frontend/`](frontend/) | Интерфейс и 3D-визуализация на TypeScript и Three.js |
| [`internal/simulator/`](internal/simulator/) | Физическая модель и расчёт температур на Go |
| [`cmd/`](cmd/) | Связь между JavaScript и расчётным модулем через WebAssembly |
| [`docs/report/check/`](docs/report/check/) | Проверка модели на примере медной нити и задачах NAFEMS |

## Участники репозитория

[@Miwm64](https://github.com/Miwm64) · [@Sozorro](https://github.com/Sozorro)
