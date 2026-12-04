// Modo libre (13_ModoLibre.js): los mismos casos que tests/test_entrada_universal.py de la versión Python, con datos
// 100 % sintéticos (no necesita el paquete del challenge). Uso: node modo_libre.js
const E = require('./entorno');

const M = E.cargarMotor();
const EAN_A = '8400000000011';
const EAN_B = '8400000000028';
const EAN_C = '8400000000035';
const MAESTRO = M.Maestro.desdeFilas(
  [['MATERIAL ID', 'CODIGO EAN', 'DESCRIPTOR', 'PVL', 'CLIENTE', 'CODIGO'],
    ['690000011', EAN_A, 'CREMA A 50ML', 1000, 'AC', '50011'],
    ['690000028', EAN_B, 'GEL B 200ML', 2000, 'AC', '50028'],
    ['690000035', EAN_C, 'SERUM C 30ML', 3000, 'AC', '50035']],
  [['Id_origen', 'Nombre_origen', 'Id_destino', 'Nombre_destino'],
    ['111', 'FARMACIAS ACME SPA', '222', 'CD ACME'],
    ['333', 'DROGUERIA OTRA LTDA', '444', 'CD OTRA']]);

function contrato(cliente, alias, solicitante, destino, extra) {
  return M.normalizarContrato(Object.assign({
    cliente, alias, solicitante, lista_maestro: 'AC', csv_prefijo: cliente + '_', lector: 'tabla_excel',
    huella: { ext: ['xlsx'], contiene: ['SKU ' + alias] }, campos: { oc: 'OC', ean: 'EAN', cantidad: 'Cantidad' }, llaves: ['ean'],
    destino: { id_destino: destino },
  }, extra || {}));
}
const CONTRATOS = { ACME: contrato('ACME', 'Acme', '111', '222'), OTRA: contrato('OTRA', 'Otra', '333', '444') };

function motor() {
  return new M.Motor(MAESTRO, Object.assign({}, CONTRATOS), new M.Repositorio(E.hojasEnMemoria(), E.archivosEnMemoria()));
}
const texto = (t, nombre) => ({ nombre: nombre || 'oc.txt', hash_md5: '', ref: '', formato: 'texto', texto: t });
const planilla = (filas, nombre) => ({ nombre: nombre || 'x.xlsx', hash_md5: '', ref: '', formato: 'xlsx', hojas: [{ titulo: 'Hoja1', oculta: false, filas }] });
const doc = (celdas) => ({ tipo: 'celdas', nombre_archivo: 'x.png', hash_md5: '', celdas, numeros_fila: celdas.map((_, i) => i + 1), lineas: [] });
const iguales = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const OC_TEXTO = `Farmacias Acme SpA
ORDEN DE COMPRA N° 4500123
Fecha de entrega: 15/12/2026
EAN             Descripción          Cant   Precio   Total
${EAN_A}   CREMA A 50ML         12     1.000    12.000
${EAN_B}   GEL B 200ML          5      2.000    10.000
TOTAL CANTIDAD 17
`;

const casos = {
  'texto pegado se lee completo y sin plantilla'() {
    const [oc] = motor().analizar(texto(OC_TEXTO));
    return oc.cliente === 'ACME' && oc.cabecera.oc === '4500123' && oc.cabecera.fecha_entrega === '2026-12-15' &&
      iguales(oc.lineas.map((l) => [l.material, l.cantidad, l.estado]), [['690000011', 12, 'OK_AUTO'], ['690000028', 5, 'OK_AUTO']]) &&
      oc.destino_id === '222' && oc.motivos.some((m) => m.codigo === 'L01');
  },
  'cantidad sin señal fuerte queda para confirmar'() {
    const [oc] = motor().analizar(texto(`Farmacias Acme\nPedido 77001\n${EAN_A} CREMA A 50ML 12 7 3\n`));
    const ln = oc.lineas[0];
    return ln.cantidad === 12 && ln.estado === 'REVISAR_CANTIDAD' && ln.motivos.some((m) => m.codigo === 'L02');
  },
  'el total impreso confirma las cantidades'() {
    const [oc] = motor().analizar(texto(`Farmacias Acme\nOC N° 9001\nCódigo  Producto  Cantidad  Descuento\n${EAN_A} CREMA A 12 3\n` +
      `${EAN_B} GEL B 5 3\nTOTAL UNIDADES: 17\n`));
    return iguales(oc.lineas.map((l) => [l.cantidad, l.estado]), [[12, 'OK_AUTO'], [5, 'OK_AUTO']]);
  },
  'un producto que no está en el maestro no se pierde'() {
    const t = OC_TEXTO.replace('TOTAL', '7790000000001   PRODUCTO NUEVO X     4      500      2.000\nTOTAL');
    const [oc] = motor().analizar(texto(t));
    const nuevo = oc.lineas[oc.lineas.length - 1];
    return oc.lineas.length === 3 && nuevo.estado === 'SIN_CRUCE' && nuevo.ean === '7790000000001';
  },
  'no procesa una OC con el cliente equivocado'() {
    try { motor().analizar(texto(OC_TEXTO.replace('Farmacias Acme SpA', 'Drogueria Otra Ltda')), 'ACME'); } catch (e) {
      return /parece una OC de Otra, no de Acme/.test(e.message);
    }
    return false;
  },
  'sin cliente reconocible pide elegirlo'() {
    try { motor().analizar(texto(OC_TEXTO.replace('Farmacias Acme SpA', ''))); } catch (e) { return /elíjalo manualmente/.test(e.message); }
    return false;
  },
  'sin productos de ISDIN lo dice'() {
    try { motor().analizar(texto('Farmacias Acme: hola, ¿me confirman el despacho de mañana?')); } catch (e) {
      return /No se encontraron productos de ISDIN/.test(e.message);
    }
    return false;
  },
  'Excel con otro formato usa sus columnas y revisa lo que no cuadra'() {
    const filas = [['Orden de compra', 'OC-8801'], [], ['Código de barras', 'Producto', 'Unidades', 'Precio unitario', 'Total'],
      [Number(EAN_A), 'CREMA A', 10, 1000, 10000], [Number(EAN_C), 'SERUM C', 4, 3000, 99999]];
    const [oc] = motor().analizar(planilla(filas, 'Acme nuevo formato.xlsx'), 'ACME');
    return oc.cabecera.oc === 'OC-8801' &&
      iguales(oc.lineas.map((l) => [l.cantidad, l.estado]), [[10, 'OK_AUTO'], [4, 'REVISAR_CANTIDAD']]) &&
      oc.motivos.some((m) => m.codigo === 'L04');
  },
  'varias OC en una tabla se separan y un dígito perdido no parte una OC'() {
    const filas = [['OC', 'EAN', 'Cantidad']].concat(Array(4).fill(['5001', EAN_A, 1]), [['500', EAN_B, 2]], Array(4).fill(['6001', EAN_C, 3]));
    const ocs = M.leerLibre(doc(filas), CONTRATOS.ACME, MAESTRO).ocs;
    return iguales(ocs.map((o) => [o.cabecera.oc, o.lineas.length]).sort(), [['5001', 5], ['6001', 4]]);
  },
  'OC consecutivas no se fusionan'() {
    const filas = [['OC', 'EAN', 'Cantidad']].concat(Array(6).fill(['8774871', EAN_A, 1]), [['8774872', EAN_B, 2]]);
    return iguales(M.leerLibre(doc(filas), CONTRATOS.ACME, MAESTRO).ocs.map((o) => o.cabecera.oc).sort(), ['8774871', '8774872']);
  },
  'dos celdas en una columna no se suman'() {
    const l = M.leerLibre(doc([['OC', 'EAN', 'Cantidad'], ['1', EAN_A, '12 | 24'], ['1', EAN_B, '6 | 6']]), CONTRATOS.ACME, MAESTRO);
    return iguales(l.ocs[0].lineas.map((x) => x.cantidad), [null, 6]);
  },
  'código con un dígito perdido pide confirmar el producto'() {
    const c = M.normalizarContrato(Object.assign({}, CONTRATOS.ACME, { campos: { ean: 'EAN', material_impreso: 'Material', cantidad: 'Cantidad' } }));
    const l = M.leerLibre(doc([['EAN', 'Material', 'Cantidad'], [EAN_A, '69000001', 5], [EAN_B, '690000028', 5]]), c, MAESTRO);
    l.ocs.forEach((oc) => M.resolver(oc, M.contratoLibre(c), MAESTRO));
    M.marcarCantidadesDudosas(l);
    const [malo, bueno] = l.ocs[0].lineas;
    return malo.estado === 'REVISAR_CONFLICTO' && /no se leyó completo/.test(malo.conflicto) &&
      malo.candidatos[0].material === '690000011' && bueno.estado === 'OK_AUTO';
  },
  'cabeceras sueltas de otro cliente no bastan para detectarlo'() {
    const otro = M.normalizarContrato(Object.assign({}, CONTRATOS.OTRA, { huella: { ext: ['xlsx'], contiene: ['Número OC', 'UPC', 'Unidades compradas', 'FAL-CL'] } }));
    const lineas = [{ pagina: 1, n: 1, texto: 'Número OC   UPC   Cant Solicitada' }, { pagina: 1, n: 2, texto: `2325262   ${EAN_A}   12` }];
    const d = { tipo: 'texto', nombre_archivo: 'x.txt', celdas: [], numeros_fila: [], lineas };
    const sin = M.detectarClienteLibre(d, { OTRA: otro }, MAESTRO);
    const con = M.detectarClienteLibre(Object.assign({}, d, { lineas: lineas.concat([{ pagina: 1, n: 3, texto: 'Unidades compradas FAL-CL' }]) }), { OTRA: otro }, MAESTRO);
    return sin === null && con === 'OTRA';
  },
  'una OC libre se confirma y el CSV usa el contrato ampliado'() {
    const m = motor();
    const [oc] = m.analizar(texto(OC_TEXTO));
    const r = m.confirmar([oc], 'pruebas');
    return r.verificacion.ok && r.csv_contenido.split('\r\n').length === 2 && r.csv_contenido.includes('4500123;15.12.2026');
  },
};

let ok = 0;
for (const [nombre, fn] of Object.entries(casos)) {
  let r;
  try { r = fn(); } catch (e) { r = false; console.log('   ' + e.stack.split('\n').slice(0, 3).join('\n   ')); }
  if (r) ok++;
  console.log(`${r ? '✅' : '❌'} ${nombre}`);
}
const total = Object.keys(casos).length;
console.log(`\n${ok}/${total} casos OK`);
process.exit(ok === total ? 0 : 1);
