import { createRequire } from "node:module";
import { readdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { build } from "esbuild";

const [, , bundleDirArg, nodeModulesDirArg] = process.argv;

if (!bundleDirArg || !nodeModulesDirArg) {
  console.error(
    "Usage: node verify-standalone-deps.mjs <bundle-dir> <node-modules-dir>"
  );
  process.exit(1);
}

const bundleDir = resolve(bundleDirArg);
const nodeModulesDir = resolve(nodeModulesDirArg);

const files = (await readdir(bundleDir, { recursive: true }))
  .filter((name) => /\.[cm]?js$/.test(name))
  .map((name) => join(bundleDir, name));
if (files.length === 0) {
  console.error(`No .js files found under ${bundleDir}`);
  process.exit(1);
}

const { metafile } = await build({
  entryPoints: files,
  bundle: true,
  packages: "external",
  platform: "node",
  format: "esm",
  outdir: bundleDir,
  write: false,
  metafile: true,
  logLevel: "error",
});
const specifiers = new Set(
  Object.values(metafile.inputs)
    .flatMap(({ imports }) => imports)
    .filter(({ external }) => external)
    .map(({ path }) => path)
);

// Same lookup Node runs from the deployed bundle.
const require = createRequire(join(nodeModulesDir, "..", "package.json"));

const missing = [];
for (const specifier of [...specifiers].sort()) {
  try {
    require.resolve(specifier, { paths: [nodeModulesDir] });
  } catch {
    missing.push(specifier);
  }
}

if (missing.length > 0) {
  console.error(
    `verify-standalone-deps: ${missing.length} bare import(s) of ${bundleDir} do not resolve from ${nodeModulesDir}:\n`
  );
  for (const specifier of missing) {
    console.error(`  - ${specifier}`);
  }
  console.error(
    "\n`pnpm --prod deploy` only links direct dependencies: declare these in apps/builder/package.json (see 'Standalone deploy' in CLAUDE.md)."
  );
  process.exit(1);
}

console.info(
  `verify-standalone-deps: all ${specifiers.size} bare imports resolve from ${nodeModulesDir}.`
);
