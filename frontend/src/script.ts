export async function loadWasm(): Promise<void> {
    const go = new Go();
    const response = await fetch('main.wasm');
    if (!response.ok) throw new Error(`main.wasm: HTTP ${response.status}`);

    const { instance } = await WebAssembly.instantiate(await response.arrayBuffer(), go.importObject);
    // Go регистрирует Simulator до первого ожидания и работает до закрытия страницы.
    void go.run(instance).catch(console.error);
    if (typeof Simulator === 'undefined') throw new Error('Модуль не зарегистрировал Simulator');
}
