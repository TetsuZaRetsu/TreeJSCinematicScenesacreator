// Bundle src/main.js and inline it into src/index.html -> dist/index.html.
//   node build.mjs            three.js from the CDN import map (only the bare "three" specifier is external,
//                             so "three/addons/..." imports still get bundled - esbuild's external:['three']
//                             would externalise them too and the page fails to resolve them)
//   node build.mjs --self     three.js bundled in (~600 KB minified): one file that opens offline
import esbuild from 'esbuild';
import fs from 'fs';
import path from 'path';
const root = process.cwd();
const self = process.argv.includes('--self');
const r = await esbuild.build({
  entryPoints: [path.join(root, 'src/main.js')], bundle: true, format: 'esm', write: false, target: 'es2022', legalComments: 'none',
  minify: self || process.argv.includes('--min'),
  plugins: self ? [] : [{ name: 'three-cdn', setup(b) { b.onResolve({ filter: /^three$/ }, () => ({ path: 'three', external: true })); } }],
  loader: { '.png': 'dataurl', '.jpg': 'dataurl', '.webp': 'dataurl' },
});
const js = r.outputFiles[0].text;
let html = fs.readFileSync(path.join(root, 'src/index.html'), 'utf8').replace('/*__APP__*/', () => js.replace(/<\/script/g, '<\\/script'));
if (self) html = html.replace(/<script type="importmap">.*?<\/script>\n/s, '');
fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
fs.writeFileSync(path.join(root, 'dist/index.html'), html);
console.log('built', (html.length / 1024).toFixed(0) + ' KB');
