// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import { nodeResolve } from "@rollup/plugin-node-resolve";
import json from "@rollup/plugin-json";
import commonjs from "@rollup/plugin-commonjs";
import terser from "@rollup/plugin-terser";
import { existsSync } from "node:fs";
import { extname } from "node:path";

// Newer @aws-sdk/credential-providers releases map their browser entries
// without a file extension (for example "./dist-es/index.browser"), and
// node-resolve doesn't add one, so the load fails. Add ".js" when the
// resolved path has no extension and the .js file exists.
const completeBrowserMapExtensions = {
  name: "complete-browser-map-extensions",
  async resolveId(source, importer, options) {
    const resolved = await this.resolve(source, importer, { ...options, skipSelf: true });
    if (resolved && !resolved.external && extname(resolved.id) === ".browser" && existsSync(`${resolved.id}.js`)) {
      return { ...resolved, id: `${resolved.id}.js` };
    }
    return resolved;
  },
};

const banner = `
// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0
`;

const input = "./src/index.mjs";
const plugins = [
  completeBrowserMapExtensions,
  nodeResolve({
    browser: true,
  }),
  json(),
  commonjs(),
  terser(),
];

export default [
  // "thin" artifacts that reference externally-installed dependencies
  // src/index.mjs is used as an unprocessed ESM artifact
  {
    input,
    plugins,
    external: [/node_modules/],
    output: [
      // CommonJS for use with require()
      {
        file: "dist/cjs/amazonLocationClient.cjs",
        format: "cjs",
        banner,
        name: "amazonLocationClient",
      },
    ],
  },
  // bundled artifacts that embed dependencies
  {
    input,
    plugins,
    // @aws-sdk/credential-providers loads @aws-sdk/credential-provider-web-identity
    // with a dynamic import, so the whole module is bundled, including
    // fromTokenFile, which that package maps to an empty module for browsers.
    // Shim the missing binding as undefined instead of failing the build.
    shimMissingExports: true,
    output: [
      // UMD for use on the web (w/o ES Modules)
      {
        file: "dist/amazonLocationClient.js",
        format: "umd",
        inlineDynamicImports: true,
        banner,
        name: "amazonLocationClient",
      },
    ],
  },
];
