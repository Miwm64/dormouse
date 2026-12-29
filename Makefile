.PHONY: build run clean

build:
	cp "$$(go env GOROOT)/lib/wasm/wasm_exec.js" frontend/public/
	GOOS=js GOARCH=wasm go build -o frontend/public/main.wasm ./cmd

run: build
	npm --prefix frontend run dev -- --port 8080

clean:
	rm -f frontend/public/main.wasm frontend/public/wasm_exec.js
