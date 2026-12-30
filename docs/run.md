# Run Dormouse locally

Use Go 1.27.1 or later, Make, Node.js 22.13+ with npm, and a browser with
WebAssembly and WebGL 2 support. Run the commands from the repository root
in Bash or Zsh.

## Start the simulator

Install the frontend dependencies on first use and whenever the lockfile changes.

```sh
npm ci --prefix frontend
```

Build the WebAssembly engine and start the Vite development server.

```sh
make run
```

Open the URL Vite prints, usually [http://localhost:8080](http://localhost:8080).
Press Ctrl+C to stop the server.

## Rebuild the engine

After changing Go code, run this command in a second terminal while Vite is running.

```sh
make build
```

The build writes `main.wasm` and the matching Go runtime, `wasm_exec.js`,
directly to `frontend/public/`. Git ignores both files. Use `make clean` to remove them.

Reload the page to use the new engine. Once the model appears, run
`Simulator.getGridView()` in the browser console to inspect the temperature
grid. See the [simulator API](simulator-api.md) for more examples.

## Build for production

After installing the frontend dependencies, run the production build.

```sh
npm run build --prefix frontend
```

This rebuilds the engine, checks the TypeScript code and bundles the app.
Serve the contents of `frontend/dist/` from the web server's root.
