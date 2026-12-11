// מייצר את אייקוני האפליקציה מהדמות שב-icons.js: node tools/make-icons.js
const { chromium } = require('playwright');
const path = require('path');
const root = path.resolve(__dirname, '..');
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage();
  const make = async (file, size, scale, round) => {
    await p.setViewportSize({ width: size, height: size });
    await p.goto('file://' + path.join(root, 'index.html'));
    await p.evaluate(({ scale, round }) => {
      document.body.innerHTML = '<div id="ico">' + window.logoSvg() + '</div>';
      const s = document.createElement('style');
      s.textContent = `
        html, body { margin: 0; height: 100%; overflow: hidden; background: transparent !important; }
        body::before { display: none; }
        #ico { position: fixed; inset: 0; background: #f6b42c; border-radius: ${round}; overflow: hidden; display: grid; place-items: center; }
        #ico::before { content: ""; position: absolute; inset: -30%; background: repeating-conic-gradient(rgba(255,243,214,.6) 0 9deg, transparent 9deg 18deg); }
        #ico .logo-svg { position: relative; width: ${scale}%; height: ${scale}%; animation: none; margin-top: 6%; }
        #ico .held { animation: none; }`;
      document.head.appendChild(s);
    }, { scale, round });
    await p.screenshot({ path: path.join(root, 'icons', file), omitBackground: true });
  };
  await make('icon-512.png', 512, 84, '22%');
  await make('icon-192.png', 192, 84, '22%');
  await make('icon-maskable-512.png', 512, 62, '0');
  await make('apple-touch-icon.png', 180, 84, '0');
  await b.close();
  console.log('icons written');
})();
