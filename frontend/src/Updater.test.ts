// updater.ts: comparación de versiones y lectura de /app-version.txt

import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchRemoteVersion, isNewerVersion } from "./lib/updater";

describe("isNewerVersion", () => {
  it("mayor publicada → true", () => {
    expect(isNewerVersion("1.2.2", "1.2.1")).toBe(true);
    expect(isNewerVersion("1.3.0", "1.2.9")).toBe(true);
    expect(isNewerVersion("2.0.0", "1.9.9")).toBe(true);
  });
  it("igual o menor → false", () => {
    expect(isNewerVersion("1.2.1", "1.2.1")).toBe(false);
    expect(isNewerVersion("1.2.0", "1.2.1")).toBe(false);
    expect(isNewerVersion("1.1.9", "1.2.1")).toBe(false);
  });
  it("tolera prefijo v y partes faltantes", () => {
    expect(isNewerVersion("v1.3", "1.2.1")).toBe(true);
    expect(isNewerVersion("1.2", "1.2.1")).toBe(false);
  });
});

describe("fetchRemoteVersion", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("lee la versión publicada", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("1.2.2\n", { status: 200 })));
    await expect(fetchRemoteVersion()).resolves.toBe("1.2.2");
  });

  it("404 o texto raro → null (sin aviso)", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("not found", { status: 404 })));
    await expect(fetchRemoteVersion()).resolves.toBeNull();
    vi.stubGlobal("fetch", vi.fn(async () => new Response("no-soy-version", { status: 200 })));
    await expect(fetchRemoteVersion()).resolves.toBeNull();
  });

  it("sin red → null", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => {
      throw new Error("offline");
    }));
    await expect(fetchRemoteVersion()).resolves.toBeNull();
  });
});
