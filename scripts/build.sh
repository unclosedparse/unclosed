#!/usr/bin/env bash
# Build ESM, CommonJS and type declarations with tsc only. No bundler.
set -euo pipefail

cd "$(dirname "$0")/.."

rm -rf dist

npx tsc -p tsconfig.esm.json
npx tsc -p tsconfig.cjs.json
npx tsc -p tsconfig.types.json

# Tell Node how to interpret each output directory.
printf '{\n  "type": "module"\n}\n' > dist/esm/package.json
printf '{\n  "type": "commonjs"\n}\n' > dist/cjs/package.json

echo "build ok"
