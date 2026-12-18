import fs from 'node:fs';
import path from 'node:path';

const cjsDir = path.resolve('dist/cjs');
for (const file of fs.readdirSync(cjsDir)) {
  if (!file.endsWith('.js')) continue;
  const srcPath = path.join(cjsDir, file);
  let code = fs.readFileSync(srcPath, 'utf8');
  code = code.replace(/require\("\.\/([^".]+)(?:\.js)?"\)/g, 'require("./$1.cjs")');
  fs.writeFileSync(path.join(cjsDir, file.replace(/\.js$/, '.cjs')), code);
  fs.unlinkSync(srcPath);
}
