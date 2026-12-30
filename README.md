# Dormouse

**Русский** · [<kbd>English</kbd>](README.en.md)

<img align="right" src="docs/images/dormouse.png" width="36%" alt="Соня спит, свернувшись клубком среди осенних листьев">

**Авторы**

- Добкес Михаил ([@Miwm64](https://github.com/Miwm64))
- Пегушина Виктория ([@Sozorro](https://github.com/Sozorro))
- Галицкий Михаил

Dormouse — браузерный 3D-симулятор теплопереноса в твёрдых телах. Выберите материал, разместите источник тепла и откройте срез, чтобы увидеть, как прогревается тело изнутри.

Расчёты выполняются в браузере. Модуль на Go, скомпилированный в WebAssembly, учитывает теплопроводность, конвекцию и излучение.
<br clear="right">

**[Открыть симулятор](http://dormouse.miwm64.spb.ru/)** · [Отчёт проекта (PDF)](report.pdf) · [Исходники отчёта (LaTeX)](docs/report/src/)

## Структура проекта

| Каталог | Назначение |
| --- | --- |
| [`frontend/`](frontend/) | Интерфейс и 3D-визуализация на TypeScript и Three.js |
| [`internal/simulator/`](internal/simulator/) | Физическая модель и расчёт температур на Go |
| [`cmd/`](cmd/) | Связь между JavaScript и расчётным модулем через WebAssembly |
| [`docs/report/check/`](docs/report/check/) | Проверка модели на примере медной нити и задачах NAFEMS |

## Локальный запуск

Понадобятся Go 1.27.1 или новее, Make, Node.js 22.13+ с npm и браузер с поддержкой WebAssembly и WebGL 2.

Выполните команды из корня проекта в Bash или Zsh.

```sh
npm ci --prefix frontend
make run
```

Команда `make run` собирает модуль WebAssembly и запускает Vite. Откройте адрес из терминала, обычно [http://localhost:8080](http://localhost:8080).

[Подробнее о сборке и запуске](docs/run.md) (на английском).
