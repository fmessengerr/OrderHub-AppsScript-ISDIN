// Prueba de punta a punta de TODO el proyecto de Apps Script (también la capa Google y la app web) con los dobles en
// memoria de google_falso.js. Ejecuta las mismas funciones que llama la página (apiInicio, apiSubir, apiAnalizar,
// apiDecidir, apiConfirmar…), en el orden de uso real.
// Lo que NO prueba: permisos reales de Google, el OCR real de Drive ni el navegador (pdf.js se usa aquí desde Node).
//
// Uso: ORDERHUB_PAQUETE=/ruta/al/paquete node simular_google.js
const fs = require('fs');
const path = require('path');
const E = require('./entorno');
const { G, Blob, libros, carpetas, archivos, props, ocrFalso, Libro } = require('./google_falso');

const RAIZ = path.join(__dirname, '..');
const PAQUETE = process.env.ORDERHUB_PAQUETE || path.join(RAIZ, '..', 'ISDIN_Coresolver_Paquete_Challenge_vFinal');
const NUEVOS = path.join(PAQUETE, '03_DATOS', '02_Formatos OC Coresolver');

let fallos = 0;
function comprobar(cond, texto) { console.log(`${cond ? '✅' : '❌'} ${texto}`); if (!cond) fallos++; }
function api(nombre, ...args) {
  const r = G[nombre](...JSON.parse(JSON.stringify(args)));
  if (!r.ok) throw new Error(`${nombre}: ${r.error}`);
  return JSON.parse(JSON.stringify(r.datos));       // google.script.run serializa ida y vuelta
}
function subir(ruta) {
  return api('apiSubir', path.basename(ruta), fs.readFileSync(ruta).toString('base64'), 'application/octet-stream');
}

async function main() {
  libros.principal = new Libro('principal', []);
  G.configurarOrderHub_(libros.principal);
  comprobar(!!props.FOLDER_BANDEJA && libros.principal.getSheetByName('Pedidos'), 'Configurar: carpetas y pestañas creadas');

  // Maestro: el Excel del paquete subido a Drive e importado con el menú
  const raiz = carpetas[props.FOLDER_RAIZ];
  const maestroXlsx = raiz.createFile(new Blob(fs.readFileSync(path.join(PAQUETE, '02_MAESTROS', 'Order_Hub_Maestros_Base.xlsx')), 'x', 'Maestro.xlsx'));
  const imp = G.importarMaestroDesdeDrive_(maestroXlsx.getId(), false);
  comprobar(imp.productos > 100 && imp.destinatarios > 5, `Importar maestro: ${imp.productos} filas de productos, ${imp.destinatarios} destinatarios`);
  const ean = libros.principal.getSheetByName('Product_Codigos').getDataRange().getDisplayValues().slice(1).map((f) => f[2]).find((v) => v);
  comprobar(/^\d{8,14}$/.test(ean), `EAN guardado como texto exacto en la planilla (${ean})`);

  const inicio = api('apiInicio');
  comprobar(inicio.configurado && inicio.clientes.length === 12 && inicio.productos.length > 100, `apiInicio: ${inicio.clientes.length} clientes, ${inicio.productos.length} productos`);
  const html = G.doGet().getContent();
  comprobar(html.includes('function agruparLineasPdf') && html.includes('data:image/png;base64') && !html.includes('<?'), 'doGet: la página se arma (pdf.js, logo y lógica incluidos)');

  // 1) Paris: 60 líneas, 11 sin cruce → se omiten 2, se dejan fuera las demás, fecha y exportar
  const paris = subir(path.join(NUEVOS, 'Ejemplo Paris.xlsx'));
  let r = api('apiAnalizar', paris.id, null, null);
  comprobar(r.ocs.length === 1 && r.ocs[0].oc.cliente === 'PARIS', 'Paris se reconoce sola por su huella');
  let oc = r.ocs[0].oc;
  comprobar(r.ocs[0].resumen.pendientes === 11, `Paris: ${r.ocs[0].resumen.pendientes} líneas por revisar (esperadas 11)`);
  const sinCruce = oc.lineas.filter((l) => l.estado === 'SIN_CRUCE');
  const conSugerencia = sinCruce.find((l) => l.candidatos.length);
  if (conSugerencia) {
    r = api('apiDecidir', oc, 'elegir', { n: conSugerencia.n, material: conSugerencia.candidatos[0].material, recordar: true });
    oc = r.oc;
    comprobar(oc.lineas.find((l) => l.n === conSugerencia.n).estado === 'OK_MANUAL', `Elegir sugerencia en la línea ${conSugerencia.n} → corregida`);
  }
  let err = '';
  try { api('apiDecidir', oc, 'corregir', { n: sinCruce[1].n, material: '999999999', cantidad: 5 }); } catch (e) { err = e.message; }
  comprobar(/no existe en el maestro/.test(err), 'Un material que no existe se rechaza (V11 / bug B6)');
  try { api('apiDecidir', oc, 'omitir', { n: sinCruce[1].n, motivo: '' }); } catch (e) { err = e.message; }
  comprobar(/Escriba por qué/.test(err), 'Omitir sin motivo no se permite');
  oc = api('apiDecidir', oc, 'omitir', { n: sinCruce[1].n, motivo: 'descontinuado' }).oc;
  oc = api('apiDecidir', oc, 'deshacer', { n: sinCruce[1].n }).oc;
  comprobar(oc.lineas.find((l) => l.n === sinCruce[1].n).estado === 'SIN_CRUCE', 'Deshacer devuelve la línea a su estado original');
  oc = api('apiDecidir', oc, 'no_cargar', {}).oc;
  oc = api('apiDecidir', oc, 'cabecera', { fecha: '2026-11-20' }).oc;
  const prev = api('apiVistaPrevia', [oc]);
  comprobar(prev.vistas.length === 1 && prev.vistas[0].verificacion.ok, `Vista previa: ${prev.vistas[0] && prev.vistas[0].verificacion.resumen}`);
  const conf = api('apiConfirmar', [oc]);
  comprobar(conf.guardados.length === 1 && conf.guardados[0].csv_nombre === 'PARIS_Pedidos_550975.csv', `Confirmar: ${conf.guardados[0] && conf.guardados[0].csv_nombre}`);
  const csvDrive = Object.values(archivos).find((a) => a.getName() === 'PARIS_Pedidos_550975.csv');
  comprobar(csvDrive && csvDrive.blob.bytes.toString('utf8') === conf.guardados[0].contenido && csvDrive.blob.bytes[0] !== 0xef,
    'El CSV en Drive es idéntico al generado (UTF-8 sin BOM)');
  comprobar(/\r\n/.test(conf.guardados[0].contenido) && !/\r\n$/.test(conf.guardados[0].contenido), 'CSV con CRLF y sin salto final');
  comprobar(conf.no_cargadas.length === 10, `Líneas no cargadas para informar al cliente: ${conf.no_cargadas.length}`);
  const hoja = (n) => new G.HojasSheets(libros.principal).leer(n);
  comprobar(hoja('Pedidos').length === 1 && hoja('Pedidos_detalle').length === 50, `Registros: Pedidos ${hoja('Pedidos').length}, Pedidos_detalle ${hoja('Pedidos_detalle').length}`);
  comprobar(hoja('Pedidos')[0].Orden_compra === '550975' && hoja('Pedidos_detalle')[0].Material_ID.length >= 9, 'OC y material quedan como texto en las hojas');
  comprobar(hoja('Equivalencias_Aprendidas').length === (conSugerencia ? 1 : 0), 'La corrección con «recordar» queda aprendida');
  comprobar(archivos[paris.id].padres[0].id === props.FOLDER_PROCESADOS && archivos[paris.id].getName() === 'Paris_OC_550975.xlsx',
    'El original se mueve a «OC procesadas» como Paris_OC_550975.xlsx');

  // 2) Reprocesar la misma OC → V02; anular → se puede volver a cargar
  const paris2 = subir(path.join(NUEVOS, 'Ejemplo Paris.xlsx'));
  r = api('apiAnalizar', paris2.id, null, null);
  comprobar(r.ocs[0].oc.motivos.some((m) => m.codigo === 'V02'), 'Volver a cargar la misma OC queda bloqueado (V02)');
  if (conSugerencia) {
    const aprendida = r.ocs[0].oc.lineas.find((l) => l.n === conSugerencia.n);
    comprobar(aprendida.estado === 'OK_APRENDIDO', 'La equivalencia aprendida se aplica sola en la siguiente OC');
  }
  api('apiAnular', 'PARIS', '550975', 'Se cargó con la fecha equivocada');
  r = api('apiAnalizar', paris2.id, null, null);
  comprobar(!r.ocs[0].oc.motivos.some((m) => m.codigo === 'V02'), 'Tras anular, la OC vuelve a poder cargarse');
  const hist = api('apiHistorial');
  comprobar(hist.filas.length === 1 && hist.total.ocs === 1, `Historial: ${hist.filas.length} exportación`);

  // 3) Salcobrand (HTML «falso XLS»), Mediven sin nº de OC, Preunic con 2 OC, Cruz Verde PDF (líneas de pdf.js)
  const sbRuta = path.join(PAQUETE, "03_DATOS/01_FORMATOS CSV'S (Cruz Verde & Salcobrand & Ahumada cuando funcionaba)/Salcobrand_OC_8815368.xls");
  r = api('apiAnalizar', subir(sbRuta).id, null, null);
  comprobar(r.ocs[0].oc.cliente === 'SALCOBRAND' && r.ocs[0].oc.destino_id, `Salcobrand (HTML): OC ${r.ocs[0].oc.cabecera.oc}, destino ${r.ocs[0].oc.destino_id}`);
  r = api('apiAnalizar', subir(path.join(NUEVOS, 'Ejemplo Mediven.xlsx')).id, null, null);
  let med = r.ocs[0].oc;
  comprobar(med.motivos.some((m) => m.codigo === 'V01'), 'Mediven sin nº de OC queda bloqueada (V01)');
  med = api('apiDecidir', med, 'cabecera', { oc: '4500123' }).oc;
  comprobar(med.cabecera.oc === '4500123' && !med.motivos.some((m) => m.codigo === 'V01'), 'Al ingresar el nº de OC se desbloquea');
  r = api('apiAnalizar', subir(path.join(NUEVOS, 'Ejemplo Preunic.xlsx')).id, null, null);
  comprobar(r.ocs.length === 2, `Preunic: ${r.ocs.length} OC en un archivo`);
  const cvRuta = path.join(PAQUETE, "03_DATOS/01_FORMATOS CSV'S (Cruz Verde & Salcobrand & Ahumada cuando funcionaba)/Cruz_Verde_OC_15814409.pdf");
  const cv = subir(cvRuta);
  const pz = await E.piezasPdf(cvRuta);
  r = api('apiAnalizar', cv.id, null, G.agruparLineasPdf(pz.paginas, pz.alturas));
  comprobar(r.ocs[0].oc.cliente === 'CRUZ_VERDE' && r.ocs[0].oc.lineas.length === 2 && r.ocs[0].resumen.pendientes === 0, `Cruz Verde (PDF leído con pdf.js): ${r.ocs[0].oc.lineas.length} líneas, todas resueltas`);

  // 4) Archivo de un formato desconocido: pregunta el cliente; OCR de una imagen
  const desconocido = api('apiSubirTexto', 'Hola, necesito 3 cajas de algo', 'Correo suelto');
  r = api('apiAnalizar', desconocido.id, null, null);
  comprobar(r.sin_cliente === true, 'Un formato desconocido no se adivina: la página pregunta el cliente');
  ocrFalso['foto.png'] = 'Farmacias Ahumada\nNro. 99887766\n98434 690031247 FP BODY LOTION 10 19.739 33 0\nTOTAL ITEM\n1 10 19.739';
  const foto = api('apiSubir', 'foto.png', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0]).toString('base64'), 'image/png');
  r = api('apiAnalizar', foto.id, 'AHUMADA', null);
  comprobar(r.ocr === true && r.ocs[0].oc.cabecera.oc === '99887766', 'Imagen leída con OCR de Drive (Ahumada)');

  // 4b) Modo libre: un correo pegado de Falabella (sin plantilla para texto) con EAN reales del maestro
  const prods = libros.principal.getSheetByName('Product_Codigos').getDataRange().getDisplayValues().slice(1).filter((f) => f[2]);
  const correo = `Estimados, Falabella envía la siguiente orden de compra N° 4123456\nFecha de entrega: 20/12/2026\n` +
    `${prods[0][2]}  PRODUCTO UNO  24\n${prods[30][2]}  PRODUCTO DOS  12\nTotal unidades: 36\n`;
  const pegado = api('apiSubirTexto', correo, 'Correo Falabella');
  r = api('apiAnalizar', pegado.id, null, null);
  oc = r.ocs && r.ocs[0] && r.ocs[0].oc;
  comprobar(oc && oc.cliente === 'FALABELLA' && oc.cabecera.oc === '4123456' && oc.lineas.length === 2 &&
    oc.lineas.every((l) => l.estado === 'OK_AUTO') && oc.motivos.some((m) => m.codigo === 'L01'),
    `Modo libre: texto pegado de Falabella → OC ${oc && oc.cabecera.oc}, ${oc && oc.lineas.length} líneas resueltas`);
  const confLibre = api('apiConfirmar', [oc]);
  comprobar(confLibre.guardados.length === 1, 'Una OC leída en modo libre se exporta (se recalcula con el contrato ampliado)');

  // 5) Plantilla nueva desde la app (cliente ficticio con el formato de Falabella renombrado)
  const base = JSON.parse(JSON.stringify(inicio.contratos.FALABELLA));
  Object.assign(base, { cliente: 'NUEVO_CLIENTE', alias: 'Nuevo', csv_prefijo: 'NUEVO_Pedidos_' });
  const fal = subir(path.join(NUEVOS, 'Ejemplo Falabella.xlsx'));
  const prueba = api('apiProbarContrato', base, fal.id, null);
  comprobar(prueba.otro_cliente === 'FALABELLA', 'Probar plantilla avisa que el formato ya lo reconoce Falabella');
  try { api('apiGuardarContrato', base, fal.id, null); err = ''; } catch (e) { err = e.message; }
  comprobar(/ya lo reconoce/.test(err), 'No se guarda una segunda plantilla para el mismo formato');
  const est = api('apiEstructura', fal.id, null);
  comprobar(est.filas && est.filas.length > 5, 'Plantillas: se muestra la estructura del archivo de ejemplo');

  // 6) Gmail: no hay GmailApp en el simulador → solo se comprueba que el menú se registra
  comprobar(typeof G.onOpen === 'function' && typeof G.leerCorreosOC === 'function', 'Menú y lector de Gmail definidos');

  console.log(`\n${fallos ? fallos + ' comprobaciones fallaron' : 'Todo OK'}`);
  process.exit(fallos ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
