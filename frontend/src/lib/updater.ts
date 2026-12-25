// Aviso de actualización de la APK:
// la web publica /app-version.txt (generado desde package.json en cada build)
// y la app compara su versión contra él al abrir. Mayor publicada = aviso.

import pkg from "../../package.json";
import { getApiBase } from "./api";

export const APP_VERSION: string = pkg.version;

/** Comparación semver simple de 3 partes: mayor / menor / parche. */
export function isNewerVersion(remote: string, current: string): boolean {
  const parse = (v: string): number[] =>
    v
      .trim()
      .replace(/^v/, "")
      .split(".")
      .map((n) => parseInt(n, 10) || 0);
  const r = parse(remote);
  const c = parse(current);
  for (let i = 0; i < 3; i++) {
    if ((r[i] ?? 0) > (c[i] ?? 0)) return true;
    if ((r[i] ?? 0) < (c[i] ?? 0)) return false;
  }
  return false;
}

/** Lee /app-version.txt de la web. Prueba el backend en uso y, si es el API
 *  directo (:4010), también el nginx de la web (:4011). null = sin info. */
export async function fetchRemoteVersion(): Promise<string | null> {
  const base = getApiBase();
  const bases = [base];
  const alt = base.replace(":4010", ":4011");
  if (alt !== base) bases.push(alt);
  for (const candidate of bases) {
    try {
      const res = await fetch(`${candidate}/app-version.txt?_=${Date.now()}`);
      if (!res.ok) continue;
      const txt = (await res.text()).trim();
      if (/^v?\d+(\.\d+){0,2}$/.test(txt)) return txt;
    } catch {
      /* siguiente origen */
    }
  }
  return null;
}

/** Versión publicada si es mayor que la instalada; null si no hay nada que avisar. */
export async function checkForUpdate(): Promise<string | null> {
  const remote = await fetchRemoteVersion();
  if (remote && isNewerVersion(remote, APP_VERSION)) return remote;
  return null;
}
