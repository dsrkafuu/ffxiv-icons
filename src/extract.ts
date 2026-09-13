import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import fontBlast from 'font-blast';
import fse from 'fs-extra';
import { parse, type Font, type Glyph } from 'opentype.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const defaultApkmDir = path.join(repoRoot, 'temp');
const workDir = path.join(defaultApkmDir, '.ffxiv-icons-work');
const outputFontDir = path.join(repoRoot, 'app', 'font');
const outputSvgDir = path.join(repoRoot, 'app', 'svg');

const FONT_FILE_NAME = 'FFXIVAppIcons.ttf';
const FONT_SVG_FILE_NAME = 'FFXIVAppIcons.svg';

type ParsedArgs = {
  apkm?: string;
  dryRun: boolean;
};

type ArchiveRunResult = {
  stdout: string;
  stderr: string;
};

function printHelp(): void {
  console.log(`Usage: bun run app:extract [options]

Options:
  --apkm <path>  Use a specific APKM file. Defaults to the newest file in temp/.
  --dry-run      Extract and generate into temp/.ffxiv-icons-work without updating app/.
  --help         Show this help message.
`);
}

function parseArgs(argv: string[]): ParsedArgs {
  const result: ParsedArgs = { dryRun: false };

  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];

    if (argument === '--help' || argument === '-h') {
      printHelp();
      process.exit(0);
    }

    if (argument === '--dry-run') {
      result.dryRun = true;
      continue;
    }

    if (argument === '--apkm') {
      const value = argv[index + 1];
      if (!value || value.startsWith('-')) {
        throw new Error('--apkm requires a file path.');
      }
      result.apkm = value;
      index += 1;
      continue;
    }

    throw new Error(`Unknown argument: ${argument}`);
  }

  return result;
}

async function resolveApkmPath(apkmArgument?: string): Promise<string> {
  if (apkmArgument) {
    const candidate = path.resolve(repoRoot, apkmArgument);
    if (!(await fse.pathExists(candidate))) {
      throw new Error(`APKM file not found: ${candidate}`);
    }
    return candidate;
  }

  if (!(await fse.pathExists(defaultApkmDir))) {
    throw new Error(`APK mirror files directory not found: ${defaultApkmDir}`);
  }

  const candidates = (await fse.readdir(defaultApkmDir))
    .filter((fileName) => fileName.toLowerCase().endsWith('.apkm'))
    .map((fileName) => path.join(defaultApkmDir, fileName));

  if (!candidates.length) {
    throw new Error(`No .apkm file found in ${defaultApkmDir}`);
  }

  const filesWithStats = await Promise.all(
    candidates.map(async (candidate) => ({
      candidate,
      modifiedAt: (await fse.stat(candidate)).mtimeMs,
    })),
  );

  filesWithStats.sort((left, right) => right.modifiedAt - left.modifiedAt);
  const newest = filesWithStats[0];
  if (!newest) {
    throw new Error(`No .apkm file found in ${defaultApkmDir}`);
  }
  return newest.candidate;
}

function run7z(args: string[]): ArchiveRunResult {
  const commands = process.platform === 'win32' ? ['7z.exe', '7zz.exe'] : ['7z', '7zz'];
  let notFound = true;

  for (const command of commands) {
    const result = spawnSync(command, args, {
      cwd: repoRoot,
      encoding: 'utf8',
      windowsHide: true,
    });

    if (result.error) {
      if ((result.error as NodeJS.ErrnoException).code === 'ENOENT') {
        continue;
      }
      throw result.error;
    }

    notFound = false;
    const stdout = String(result.stdout ?? '');
    const stderr = String(result.stderr ?? '');

    if (result.status !== 0) {
      throw new Error(
        [`7z ${args.join(' ')}`, stdout.trim(), stderr.trim()].filter(Boolean).join('\n'),
      );
    }

    return { stdout, stderr };
  }

  if (notFound) {
    throw new Error('7z/7zz was not found. Install a 7-Zip compatible CLI and retry.');
  }

  throw new Error('Unable to execute 7z.');
}

function archiveEntryPaths(listing: string): string[] {
  return listing
    .split(/\r?\n/)
    .flatMap((line) => {
      const match = line.match(/^Path = (.+)$/);
      return match?.[1] ? [match[1]] : [];
    })
    .filter((entry) => entry !== 'D:\\' && entry !== '');
}

function archivePathMatchesFont(entry: string): boolean {
  return path.basename(entry.replaceAll('\\', '/')).toLowerCase() === FONT_FILE_NAME.toLowerCase();
}

function toArrayBuffer(buffer: Buffer): ArrayBuffer {
  return buffer.buffer.slice(
    buffer.byteOffset,
    buffer.byteOffset + buffer.byteLength,
  ) as ArrayBuffer;
}

function escapeXmlAttribute(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function numberToAttribute(value: number | undefined, fallback: number): string {
  return Number.isFinite(value) ? String(value) : String(fallback);
}

function glyphName(glyph: Glyph): string {
  const name = glyph.name?.trim();
  if (name) return name;

  const firstUnicode = glyph.unicodes?.[0];
  return firstUnicode === undefined ? '.notdef' : `uni${firstUnicode.toString(16).toUpperCase()}`;
}

function glyphPathData(glyph: Glyph, unitsPerEm: number): string {
  return (
    glyph
      .getPath(0, 0, unitsPerEm)
      // opentype.js uses a baseline at y=0; SVG fonts used by font-blast use
      // the opposite sign with that same baseline, so flip around y=0 here.
      .toPathData({ decimalPlaces: 2, flipY: true, flipYBase: 0, optimize: true })
      .trim()
  );
}

function createSvgFont(font: Font): string {
  const head = font.tables?.head;
  const os2 = font.tables?.os2;
  const glyphMarkup: string[] = [];
  const codePoints: number[] = [];

  for (let index = 0; index < font.glyphs.length; index += 1) {
    const glyph = font.glyphs.get(index);
    const name = escapeXmlAttribute(glyphName(glyph));
    const advanceWidth = numberToAttribute(glyph.advanceWidth, font.unitsPerEm);
    const pathData = glyphPathData(glyph, font.unitsPerEm);
    const pathAttribute = pathData ? `\n d="${escapeXmlAttribute(pathData)}"` : '';
    const unicodes = glyph.unicodes ?? [];

    for (const unicode of unicodes) {
      codePoints.push(unicode);
      glyphMarkup.push(
        `    <glyph glyph-name="${name}" unicode="&#x${unicode.toString(16)};" horiz-adv-x="${advanceWidth}"${pathAttribute} />`,
      );
    }

    if (!unicodes.length && index === 0) {
      glyphMarkup.push(`    <glyph glyph-name="${name}" horiz-adv-x="0" />`);
    }
  }

  const uniqueCodePoints = [...new Set(codePoints)].sort((left, right) => left - right);
  const firstCodePoint = uniqueCodePoints[0];
  const lastCodePoint = uniqueCodePoints.at(-1);
  const unicodeRange =
    firstCodePoint !== undefined && lastCodePoint !== undefined
      ? `U+${firstCodePoint.toString(16).toUpperCase()}-${lastCodePoint.toString(16).toUpperCase()}`
      : '';
  const bbox = [head?.xMin, head?.yMin, head?.xMax, head?.yMax]
    .map((value, index) =>
      numberToAttribute(value, index === 0 || index === 1 ? 0 : font.unitsPerEm),
    )
    .join(' ');
  const ascent = numberToAttribute(font.ascender, font.unitsPerEm);
  const descent = numberToAttribute(font.descender, 0);
  const weight = numberToAttribute(os2?.usWeightClass, 400);

  return `<?xml version="1.0" standalone="no"?>
<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd" >
<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" version="1.1">
<metadata>Generated from FFXIVAppIcons.ttf by ffxiv-icons</metadata>
<defs>
<font id="FFXIVAppIcons" horiz-adv-x="${font.unitsPerEm}" >
  <font-face
    font-family="FFXIVAppIcons"
    font-weight="${weight}"
    font-stretch="normal"
    units-per-em="${font.unitsPerEm}"
    ascent="${ascent}"
    descent="${descent}"
    bbox="${bbox}"
    unicode-range="${unicodeRange}"
  />
<missing-glyph horiz-adv-x="0" />
${glyphMarkup.join('\n')}
</font>
</defs>
</svg>
`;
}

async function extractFont(apkmPath: string, apkDir: string, fontDir: string): Promise<string> {
  run7z(['e', apkmPath, '*.apk', `-o${apkDir}`, '-y']);

  const apkFiles = (await fse.readdir(apkDir))
    .filter((fileName) => fileName.toLowerCase().endsWith('.apk'))
    .sort((left, right) => left.localeCompare(right));

  if (!apkFiles.length) {
    throw new Error(`No nested APK files found in ${apkmPath}`);
  }

  for (const apkFileName of apkFiles) {
    const apkPath = path.join(apkDir, apkFileName);
    const entries = archiveEntryPaths(run7z(['l', '-slt', apkPath]).stdout);
    const fontEntry = entries.find(archivePathMatchesFont);
    if (!fontEntry) continue;

    run7z(['e', apkPath, fontEntry, `-o${fontDir}`, '-y']);
    const extractedPath = path.join(fontDir, FONT_FILE_NAME);
    if (!(await fse.pathExists(extractedPath))) {
      throw new Error(`7z reported the font entry but did not extract ${extractedPath}`);
    }

    console.log(`Found ${FONT_FILE_NAME} in ${apkFileName}: ${fontEntry}`);
    return extractedPath;
  }

  throw new Error(`Could not find ${FONT_FILE_NAME} in any nested APK.`);
}

async function generateIcons(
  fontPath: string,
  generatedDir: string,
): Promise<{
  fontSvgPath: string;
  iconCount: number;
  jobIconNames: string[];
}> {
  const fontBuffer = await fse.readFile(fontPath);
  const font = parse(toArrayBuffer(fontBuffer));
  const fontSvgPath = path.join(path.dirname(fontPath), FONT_SVG_FILE_NAME);
  await fse.writeFile(fontSvgPath, createSvgFont(font), 'utf8');

  await fse.emptyDir(generatedDir);
  await fontBlast(fontSvgPath, generatedDir);
  // Keep the verification page tied to the extracted source font. This also
  // avoids the timestamp that svg2ttf writes into a regenerated TTF.
  await fse.copyFile(fontPath, path.join(generatedDir, 'source-font.ttf'));

  const generatedIconDir = path.join(generatedDir, 'svg');
  const iconNames = (await fse.readdir(generatedIconDir)).filter((fileName) =>
    fileName.endsWith('.svg'),
  );
  const jobIconNames = iconNames
    .filter((fileName) => /^class_job_\d+\.svg$/i.test(fileName))
    .sort((left, right) => left.localeCompare(right));

  if (!jobIconNames.includes('class_job_043.svg')) {
    throw new Error('Generated icon set does not contain class_job_043.svg. Aborting sync.');
  }

  if (
    !(await fse.pathExists(path.join(generatedDir, 'source-font.ttf'))) ||
    !(await fse.pathExists(path.join(generatedDir, 'verify.html')))
  ) {
    throw new Error('font-blast did not produce its verification files. Aborting sync.');
  }

  return { fontSvgPath, iconCount: iconNames.length, jobIconNames };
}

async function syncOutputs(
  fontPath: string,
  fontSvgPath: string,
  generatedDir: string,
): Promise<void> {
  await fse.ensureDir(outputFontDir);
  await fse.copyFile(fontPath, path.join(outputFontDir, FONT_FILE_NAME));
  await fse.copyFile(fontSvgPath, path.join(outputFontDir, FONT_SVG_FILE_NAME));

  // app/svg is generated output; replace only this exact directory after validation.
  await fse.remove(outputSvgDir);
  await fse.copy(generatedDir, outputSvgDir);
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const apkmPath = await resolveApkmPath(args.apkm);
  const apkDir = path.join(workDir, 'apk');
  const fontDir = path.join(workDir, 'font');
  const generatedDir = path.join(workDir, 'generated');

  await fse.ensureDir(path.dirname(workDir));
  await fse.emptyDir(workDir);
  await fse.ensureDir(apkDir);
  await fse.ensureDir(fontDir);

  console.log(`Using APKM: ${path.relative(repoRoot, apkmPath)}`);
  const fontPath = await extractFont(apkmPath, apkDir, fontDir);
  const generated = await generateIcons(fontPath, generatedDir);

  console.log(
    `Validated ${generated.iconCount} SVG icons and ${generated.jobIconNames.length} job icons: ${generated.jobIconNames.at(-1)}`,
  );

  if (args.dryRun) {
    console.log(`Dry run complete. Generated files are in ${path.relative(repoRoot, workDir)}.`);
    return;
  }

  await syncOutputs(fontPath, generated.fontSvgPath, generatedDir);
  console.log(
    `Updated ${path.relative(repoRoot, outputFontDir)} and ${path.relative(repoRoot, outputSvgDir)}.`,
  );
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
