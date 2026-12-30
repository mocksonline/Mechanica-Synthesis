import {build} from "esbuild";
import {copyFileSync,existsSync} from "node:fs";
import path from "node:path";
const out=path.resolve(process.argv[2]||"out");if(!existsSync(path.join(out,"scene.json")))throw new Error("Missing compiled scene.json in "+out);
await build({entryPoints:["viewer/viewer.js"],bundle:true,minify:true,outfile:path.join(out,"viewer.js"),legalComments:"linked"});
copyFileSync("viewer/index.html",path.join(out,"index.html"));
console.log("Viewer built at "+out);
