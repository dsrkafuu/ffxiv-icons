import path from 'path';
import url from 'url';

import fontBlast from 'font-blast';
import fse from 'fs-extra';

const __dirname = path.dirname(url.fileURLToPath(import.meta.url));

const svgFull = path.resolve(__dirname, '../app/font/FFXIVAppIcons.svg');
const outDir = path.resolve(__dirname, '../app/svg/');
fse.ensureDirSync(outDir);

fontBlast(svgFull, outDir);
