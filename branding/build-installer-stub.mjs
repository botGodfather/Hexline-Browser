// Makes installer/7zSD.Win32.sfx: Mozilla's 7-Zip self-extractor (the outer .exe of the installer) with Hexline's
// name, version strings and icon, so the downloaded installer no longer says "Firefox / Mozilla".
// Run: cd branding && npm install && node build-installer-stub.mjs <firefox-source-dir>
import { copyFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import rceditModule from 'rcedit';
const rcedit = rceditModule.rcedit ?? rceditModule;

const here = dirname(fileURLToPath(import.meta.url));
const source = process.argv[2];
if (!source) throw new Error('Usage: node build-installer-stub.mjs <firefox-source-dir>');

const out = join(here, '..', 'installer', '7zSD.Win32.sfx');
mkdirSync(dirname(out), { recursive: true });
copyFileSync(join(source, 'other-licenses', '7zstub', 'firefox', '7zSD.Win32.sfx'), out);
await rcedit(out, {
  icon: join(here, 'hexline', 'firefox.ico'),
  'version-string': {
    ProductName: 'Hexline Browser',
    CompanyName: 'Hexline',
    FileDescription: 'Hexline Browser Installer',
    LegalCopyright: 'Hexline Browser, based on Mozilla Firefox source code, available under the MPL 2.0',
    OriginalFilename: 'Hexline Browser Setup.exe',
    InternalName: 'Hexline Browser Setup',
  },
});
console.log('Installer stub written to', out);
