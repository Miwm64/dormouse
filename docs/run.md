# Run Dormouse locally

Use Go 1.27.1 or later, Make, Node.js 22.13+ with npm, and a browser with
WebAssembly and WebGL 2 support. Run the commands from the repository root
in Bash or Zsh.

## Start the simulator

The repository includes a prebuilt engine in `frontend/public/`.

```sh
npm ci --prefix frontend
npm run dev --prefix frontend
```

Open the URL Vite prints, usually [http://localhost:5173](http://localhost:5173).
Use Vite for development because the static server started by `make run`
cannot compile TypeScript.

## Rebuild the engine

After changing the Go code, rebuild the module and copy it together with
the matching Go runtime to the directory Vite serves.

```sh
make build
cp frontend/main.wasm frontend/wasm_exec.js frontend/public/
```

Reload the page to use the new engine. Once the model appears, run
`Simulator.getGridView()` in the browser console to inspect the temperature
grid. See the [simulator API](simulator-api.md) for more examples.
