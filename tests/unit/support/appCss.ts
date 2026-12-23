import fs from "node:fs";
import path from "node:path";
import tailwindcss from "@tailwindcss/postcss";
import postcss from "postcss";

let compiled: Promise<string> | undefined;

/**
 * El CSS de la app (`globals.css` con Tailwind), compilado como en el build: para
 * probar qué clase gana de verdad cuando dos compiten. Una vez por worker.
 */
export const appCss = () =>
  (compiled ??= (async () => {
    const from = path.join(process.cwd(), "src/app/globals.css");
    const result = await postcss([tailwindcss()]).process(fs.readFileSync(from, "utf8"), { from });
    return result.css;
  })());
