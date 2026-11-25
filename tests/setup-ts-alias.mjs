import fs from "node:fs";
import path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import Module from "node:module";

const rootDir = process.cwd();

function tryResolveFile(candidateBase) {
  const candidates = [
    candidateBase,
    `${candidateBase}.ts`,
    `${candidateBase}.tsx`,
    `${candidateBase}.js`,
    `${candidateBase}.mjs`,
    path.join(candidateBase, "index.ts"),
    path.join(candidateBase, "index.js"),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c) && fs.statSync(c).isFile()) {
      return pathToFileURL(c).href;
    }
  }
  return null;
}

if (typeof Module.registerHooks === "function") {
  Module.registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === "next/server") {
        return nextResolve("next/server.js", context);
      }
      if (specifier.startsWith("@/")) {
        const mapped = path.join(rootDir, specifier.slice(2));
        const hit = tryResolveFile(mapped);
        if (hit) return { url: hit, shortCircuit: true };
      }
      if (
        (specifier.startsWith("./") || specifier.startsWith("../")) &&
        context.parentURL?.startsWith("file://")
      ) {
        const parentDir = path.dirname(fileURLToPath(context.parentURL));
        const mapped = path.resolve(parentDir, specifier);
        const hit = tryResolveFile(mapped);
        if (hit) return { url: hit, shortCircuit: true };
      }
      return nextResolve(specifier, context);
    },
  });
}
