import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import ts from "typescript";

/**
 * Empaqueta componentes REALES de `src/` para montarlos en Chromium, sin
 * bundler ni dev server. Mismo cargador CommonJS mínimo que
 * `main-dialog-close-button.spec.ts`, con tres opciones más: `aliases` (para
 * elegir el build de navegador de un paquete que Node resuelve al suyo), `env`
 * (lo que el código lee de `process.env`) y `stubs` (para cambiar un módulo por
 * otro código y no empaquetar lo que ese módulo importa).
 */

const root = process.cwd();
const projectRequire = createRequire(path.join(root, "package.json"));
const SOURCE_EXTENSIONS = [".tsx", ".ts", "/index.tsx", "/index.ts"];

interface BrowserBundleOptions {
  /** Nombre del paquete → archivo, relativo a la raíz del repo. */
  aliases?: Record<string, string>;
  env?: Record<string, string>;
  /** Módulo (ruta con `@/` o paquete) → código CommonJS que lo reemplaza. */
  stubs?: Record<string, string>;
}

const resolveSource = (base: string) => {
  if (fs.existsSync(base) && fs.statSync(base).isFile()) return base;
  const found = SOURCE_EXTENSIONS.map((ext) => base + ext).find((file) => fs.existsSync(file));
  if (!found) throw new Error(`No se encontró el módulo ${base}`);
  return found;
};

const readModule = (file: string) => {
  const code = fs.readFileSync(file, "utf8");
  if (!/\.tsx?$/.test(file)) return code;
  return ts.transpileModule(code, {
    fileName: file,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
    },
  }).outputText;
};

/** Script que deja los módulos de `entries`, en orden, en `window.__modules`. */
export const bundleForBrowser = (
  entries: string[],
  { aliases = {}, env = {}, stubs = {} }: BrowserBundleOptions = {},
): string => {
  const resolveSpec = (spec: string, fromFile: string) => {
    if (aliases[spec]) return path.join(root, aliases[spec]);
    if (spec.startsWith("@/")) return resolveSource(path.join(root, spec.slice(2)));
    if (/\.tsx?$/.test(fromFile) && spec.startsWith(".")) {
      return resolveSource(path.join(path.dirname(fromFile), spec));
    }
    return projectRequire.resolve(spec, { paths: [path.dirname(fromFile)] });
  };

  const stubByFile = new Map(
    Object.entries(stubs).map(([spec, code]) => [resolveSpec(spec, path.join(root, "package.json")), code]),
  );
  const modules = new Map<string, { code: string; deps: Record<string, string> }>();
  const queue: string[] = [];
  const enqueue = (file: string) => {
    if (modules.has(file)) return;
    modules.set(file, { code: "", deps: {} });
    queue.push(file);
  };

  const entryIds = entries.map((spec) => resolveSpec(spec, path.join(root, "package.json")));
  entryIds.forEach(enqueue);

  while (queue.length > 0) {
    const file = queue.shift()!;
    const code = stubByFile.get(file) ?? readModule(file);
    const deps: Record<string, string> = {};
    for (const match of code.matchAll(/require\(\s*["']([^"']+)["']\s*\)/g)) {
      // Un `require` opcional que no está instalado no se empaqueta: si de
      // verdad se llamara, el cargador fallaría en la página y la prueba con él.
      try {
        deps[match[1]] = resolveSpec(match[1], file);
      } catch {
        continue;
      }
      if (path.isAbsolute(deps[match[1]])) enqueue(deps[match[1]]);
    }
    modules.set(file, { code, deps });
  }

  const table = [...modules.entries()]
    .map(
      ([id, mod]) =>
        `${JSON.stringify(id)}: { deps: ${JSON.stringify(mod.deps)}, fn: function (module, exports, require) {\n${mod.code}\n} }`,
    )
    .join(",\n");

  return `
    window.process = { env: ${JSON.stringify({ NODE_ENV: "production", ...env })} };
    (function () {
      var defs = {${table}};
      var cache = {};
      function load(id) {
        if (cache[id]) return cache[id].exports;
        var mod = { exports: {} };
        cache[id] = mod;
        defs[id].fn(mod, mod.exports, function (spec) {
          var dep = defs[id].deps[spec];
          if (!dep || !defs[dep]) throw new Error("Módulo no empaquetado: " + spec);
          return load(dep);
        });
        return mod.exports;
      }
      window.__modules = ${JSON.stringify(entryIds)}.map(load);
    })();
  `;
};
