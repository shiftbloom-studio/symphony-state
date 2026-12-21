import { createOrchestratedAdapter } from "../src/core/orchestrator";
import { createAtomAdapter } from "../src/adapters/atom";

describe("optimistic orchestration", () => {
  it("follows the first source until something is written", () => {
    const server = createAtomAdapter("v1");
    const adapter = createOrchestratedAdapter<string>({
      instruments: [
        { id: "server", source: server, priority: 1 },
        { id: "draft", source: createAtomAdapter(""), priority: 2 }
      ],
      writeTo: "draft",
      optimistic: true
    });
    server.set("v2");
    expect(adapter.get()).toBe("v2");
  });

  it("shows a write at once and the server's answer after it", () => {
    const server = createAtomAdapter({ stock: 1 });
    const cache = createAtomAdapter({ stock: 1 });
    const adapter = createOrchestratedAdapter<{ stock: number }>({
      instruments: [
        { id: "server", source: server, priority: 2 },
        { id: "cache", source: cache, priority: 1 }
      ],
      writeTo: "cache",
      optimistic: true
    });

    adapter.set({ stock: 5 });
    expect(adapter.get()).toEqual({ stock: 5 });

    // A notification without a new value is not an answer.
    server.set({ stock: 1 });
    expect(adapter.get()).toEqual({ stock: 5 });

    server.set({ stock: 4 });
    expect(adapter.get()).toEqual({ stock: 4 });
    expect(adapter.getSnapshot()).toMatchObject({
      driver: "server",
      sources: { optimistic: { stale: true } }
    });

    adapter.set({ stock: 7 });
    expect(adapter.get()).toEqual({ stock: 7 });
  });

  it("falls back to a written draft that outranks the server", () => {
    const server = createAtomAdapter("v1");
    const adapter = createOrchestratedAdapter<string>({
      instruments: [
        { id: "server", source: server, priority: 1 },
        { id: "draft", source: createAtomAdapter(""), priority: 2 }
      ],
      writeTo: "draft",
      optimistic: true
    });
    adapter.set("mine");
    server.set("v2");
    expect(adapter.getSnapshot()).toMatchObject({ value: "mine", driver: "draft" });
  });
});
