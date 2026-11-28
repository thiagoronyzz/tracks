// Gera as texturas dos efeitos em PNG para conferência visual.
import { installCanvasStub } from './lib/canvas-stub.mjs';
installCanvasStub();
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { makeFlashTexture, makeHoleTexture, makePuffTexture, makeSparkTexture } from '../src/weapon/fx.js';

function writePPM(file, tex) {
  const { image } = tex;
  const w = image.width;
  const h = image.height;
  const head = Buffer.from(`P6\n${w} ${h}\n255\n`, 'ascii');
  // DataTexture: linhas de baixo para cima na convenção do three -> desinverte
  const rgb = Buffer.alloc(w * h * 3);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const si = ((h - 1 - y) * w + x) * 4;
      const di = (y * w + x) * 3;
      // compõe sobre fundo cinza médio para ver o alfa
      const a = image.data[si + 3] / 255;
      for (let k = 0; k < 3; k++) {
        const c = image.data[si + k];
        rgb[di + k] = Math.round(c * a + 70 * (1 - a));
      }
    }
  }
  fs.writeFileSync(file.replace(/\.png$/, '.ppm'), Buffer.concat([head, rgb]));
  execFileSync('convert', [file.replace(/\.png$/, '.ppm'), file]);
  fs.unlinkSync(file.replace(/\.png$/, '.ppm'));
}

const list = [
  ['/tmp/fx-flash.png', makeFlashTexture()],
  ['/tmp/fx-hole.png', makeHoleTexture()],
  ['/tmp/fx-puff.png', makePuffTexture()],
  ['/tmp/fx-spark.png', makeSparkTexture()],
];
for (const [f, t] of list) { writePPM(f, t); console.log('escrito', f, t.image.width + 'x' + t.image.height); }
// folha única lado a lado
execFileSync('convert', ['/tmp/fx-flash.png', '/tmp/fx-hole.png', '/tmp/fx-puff.png', '/tmp/fx-spark.png', '+append', '/tmp/fx-sheet.png']);
console.log('escrito /tmp/fx-sheet.png');
