# Dormouse

[<kbd>Русский</kbd>](README.md) · **English**

<img align="right" src="docs/images/dormouse.png" width="36%" alt="A dormouse curled up asleep among autumn leaves">

**Authors**

- Mikhail Dobkes ([@Miwm64](https://github.com/Miwm64))
- Viktoria Pegushina ([@Sozorro](https://github.com/Sozorro))
- Mikhail Galitsky

Dormouse is a browser-based 3D simulator for heat transfer in solids. Choose a material, place a heat source, and move the cross section to see how heat spreads through the object.

All calculations run in the browser. The simulation engine, written in Go and compiled to WebAssembly, models conduction, convection, and radiation.
<br clear="right">

**[Open simulator](http://dormouse.miwm64.spb.ru/)** · [Project report (PDF, in Russian)](report.pdf) · [Report source (LaTeX)](docs/report/src/)

## Project structure

| Directory | Purpose |
| --- | --- |
| [`frontend/`](frontend/) | User interface and 3D visualization with TypeScript and Three.js |
| [`internal/simulator/`](internal/simulator/) | Go engine that computes the temperature field |
| [`cmd/`](cmd/) | WebAssembly bridge between JavaScript and the Go engine |
| [`docs/report/check/`](docs/report/check/) | Model validation using a copper wire and NAFEMS benchmarks |

## Run locally

You'll need Go 1.27.1 or later, Make, Node.js 22.13+ with npm, and a browser that supports WebAssembly and WebGL 2.

Run these commands from the repository root in Bash or Zsh.

```sh
npm ci --prefix frontend
make run
```

`make run` builds the WebAssembly module and starts Vite. Open the URL printed in the terminal, usually [http://localhost:8080](http://localhost:8080).

See the [build and run guide](docs/run.md) for more details.
