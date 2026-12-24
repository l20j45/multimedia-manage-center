// Genera public/app-version.txt con la versión de package.json:
// es el "último release publicado" que la app consulta para el aviso
// de actualización (sube automáticamente en cada build).
import { readFileSync, writeFileSync } from "node:fs";

const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
writeFileSync(new URL("../public/app-version.txt", import.meta.url), pkg.version + "\n");
console.log("app-version.txt:", pkg.version);
