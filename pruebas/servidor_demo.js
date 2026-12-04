// Servidor local para ver y probar la app web SIN cuenta de Google: sirve la página real (src/Index.html armada como lo
// hace HtmlService) y responde google.script.run con las funciones reales de src/, sobre los dobles de google_falso.js.
// Deja en la bandeja los ejemplos del paquete del challenge para probar.
//
// Uso: ORDERHUB_PAQUETE=/ruta/al/paquete node servidor_demo.js   →   http://localhost:8765
const fs = require('fs');
const http = require('http');
const path = require('path');
const { G, Blob, libros, carpetas, props, Libro } = require('./google_falso');

const PAQUETE = process.env.ORDERHUB_PAQUETE || path.join(__dirname, '..', '..', 'ISDIN_Coresolver_Paquete_Challenge_vFinal');
const PUERTO = Number(process.env.PUERTO || 8765);

libros.principal = new Libro('principal', []);
G.configurarOrderHub_(libros.principal);
const raiz = carpetas[props.FOLDER_RAIZ];
const maestro = raiz.createFile(new Blob(fs.readFileSync(path.join(PAQUETE, '02_MAESTROS', 'Order_Hub_Maestros_Base.xlsx')), 'x', 'Maestro.xlsx'));
G.importarMaestroDesdeDrive_(maestro.getId(), false);
const bandeja = carpetas[props.FOLDER_BANDEJA];
const ejemplos = [
  '03_DATOS/02_Formatos OC Coresolver/Ejemplo Paris.xlsx',
  '03_DATOS/02_Formatos OC Coresolver/Ejemplo GlobalPharma.xlsx',
  '03_DATOS/02_Formatos OC Coresolver/Ejemplo Mediven.xlsx',
  '03_DATOS/02_Formatos OC Coresolver/Ejemplo Ahumada.pdf',
  "03_DATOS/01_FORMATOS CSV'S (Cruz Verde & Salcobrand & Ahumada cuando funcionaba)/Cruz_Verde_OC_15814409.pdf",
  "03_DATOS/01_FORMATOS CSV'S (Cruz Verde & Salcobrand & Ahumada cuando funcionaba)/Salcobrand_OC_8815368.xls",
];
ejemplos.forEach((r) => bandeja.createFile(new Blob(fs.readFileSync(path.join(PAQUETE, r)), 'x', path.basename(r))));

const PUENTE = `<script>
  // google.script.run de mentira: cada llamada va por HTTP a las funciones reales del proyecto (servidor_demo.js).
  window.google = { script: { get run() {
    var ok = function () {}, mal = function () {};
    var p = new Proxy({}, { get: function (_, fn) {
      if (fn === 'withSuccessHandler') return function (f) { ok = f; return p; };
      if (fn === 'withFailureHandler') return function (f) { mal = f; return p; };
      return function () {
        fetch('/api/' + fn, { method: 'POST', body: JSON.stringify(Array.prototype.slice.call(arguments)) })
          .then(function (r) { return r.json(); }).then(ok).catch(mal);
      };
    } });
    return p;
  } } };
</script>`;

http.createServer((req, res) => {
  if (req.method === 'GET' && (req.url === '/' || req.url.startsWith('/?'))) {
    const html = G.doGet().getContent().replace('<head>', '<head>' + PUENTE);
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
    return;
  }
  const m = /^\/api\/(api\w+)$/.exec(req.url);
  if (req.method === 'POST' && m && typeof G[m[1]] === 'function') {
    let cuerpo = '';
    req.on('data', (c) => { cuerpo += c; });
    req.on('end', () => {
      const r = G[m[1]](...JSON.parse(cuerpo || '[]'));
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(r));
    });
    return;
  }
  res.writeHead(404); res.end();
}).listen(PUERTO, '127.0.0.1', () => console.log(`Order Hub (simulado) en http://localhost:${PUERTO}`));
