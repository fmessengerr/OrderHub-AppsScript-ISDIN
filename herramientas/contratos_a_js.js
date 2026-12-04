// Convierte los contratos YAML del repo (contratos/*.yaml) en src/02_Contratos.js para Apps Script.
// Apps Script no lee YAML: los contratos viajan como objetos JavaScript, con el MISMO contenido.
// Único cambio: los grupos con nombre de Python «(?P<campo>…)» pasan a la sintaxis de JavaScript «(?<campo>…)».
// Uso (desde apps_script_completo/pruebas):  npm run contratos
const fs = require('fs');
const path = require('path');
const yaml = require(require.resolve('js-yaml', { paths: [path.join(__dirname, '..', 'pruebas')] }));

const RAIZ = path.join(__dirname, '..');
const carpeta = path.join(RAIZ, 'contratos');
const salida = path.join(__dirname, '..', 'src', '02_Contratos.js');

function convertirRegex(valor) {
  if (typeof valor === 'string') return valor.replace(/\(\?P</g, '(?<');
  if (Array.isArray(valor)) return valor.map(convertirRegex);
  if (valor && typeof valor === 'object') {
    const o = {};
    for (const [k, v] of Object.entries(valor)) o[k] = convertirRegex(v);
    return o;
  }
  return valor;
}

const contratos = {};
for (const nombre of fs.readdirSync(carpeta).filter((n) => n.endsWith('.yaml')).sort()) {
  const datos = convertirRegex(yaml.load(fs.readFileSync(path.join(carpeta, nombre), 'utf8')));
  if (datos.activo === false) continue;
  delete datos.notas;
  contratos[datos.cliente] = datos;
}

const js = `/**
 * Contratos de cliente (generado desde contratos/*.yaml con herramientas/contratos_a_js.js — no editar a mano).
 * Un cliente nuevo se agrega sin programar desde la app (pestaña «Plantillas»), y queda en la hoja «Contratos».
 */
var CONTRATOS_BASE = ${JSON.stringify(contratos, null, 2)};
`;
fs.writeFileSync(salida, js);
console.log(`${Object.keys(contratos).length} contratos → ${path.relative(RAIZ, salida)}`);
