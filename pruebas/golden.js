// Golden set del motor de Apps Script: los MISMOS casos que `orderhub golden` (golden/casos.yaml) y los mismos CSV
// esperados, comparados byte a byte. Además confirma cada caso con CSV por el flujo completo (Motor.confirmar →
// verificador independiente → registros en hojas) para probar la persistencia.
//
// Uso:  ORDERHUB_PAQUETE=/ruta/al/paquete [ORDERHUB_DATOS_LOGISTICOS=/ruta.xlsx] node golden.js
const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');
const E = require('./entorno');

const RAIZ = path.join(__dirname, '..');
const PAQUETE = process.env.ORDERHUB_PAQUETE || path.join(RAIZ, '..', 'ISDIN_Coresolver_Paquete_Challenge_vFinal');
const LOGISTICOS = process.env.ORDERHUB_DATOS_LOGISTICOS ||
  path.join(PAQUETE, '02_MAESTROS', 'Datos_Logisticos_Ref_ISDIN_Chile.xlsx');

function ruta(r) {
  return r.startsWith('paquete:') ? path.join(PAQUETE, r.slice('paquete:'.length)) : path.join(RAIZ, 'golden', r);
}

function nuevoMaestro(M, conLogistico) {
  const archivo = path.join(PAQUETE, '02_MAESTROS', 'Order_Hub_Maestros_Base.xlsx');
  const maestro = M.Maestro.desdeFilas(E.matrizHoja(archivo, 'Product_Codigos'), E.matrizHoja(archivo, 'Destinatarios'));
  if (conLogistico) maestro.agregarLogistico(E.hojasExcel(LOGISTICOS)[0].filas);
  return maestro;
}

async function ejecutarCaso(M, caso, contratos, maestros) {
  const maestro = maestros[caso.datos_logisticos ? 'logistico' : 'oficial'];
  const hojas = E.hojasEnMemoria();
  for (const oc of caso.ya_registradas || []) {
    hojas.anexar('Pedidos', ['Cliente', 'Orden_compra'], [[caso.cliente, oc]]);
  }
  const repo = new M.Repositorio(hojas, E.archivosEnMemoria());
  const motor = new M.Motor(maestro, contratos, repo);
  let ocs = [];
  for (const e of caso.entradas) ocs = ocs.concat(motor.analizar(await E.lectura(M, ruta(e)), caso.cliente));
  if (!ocs.length) return [false, 'no se leyó ninguna OC del archivo'];
  if (caso.fecha_preferente) {
    const f = caso.fecha_preferente instanceof Date ? caso.fecha_preferente.toISOString().slice(0, 10) : String(caso.fecha_preferente);
    ocs.forEach((oc) => { oc.fecha_preferente = f; });
  }
  const noOk = ocs.reduce((s, oc) => s + oc.lineas.filter((ln) => !M.esOk(ln.estado)).length, 0);
  if (caso.lineas_revisar_esperadas !== undefined && caso.lineas_revisar_esperadas !== null && noOk !== caso.lineas_revisar_esperadas) {
    return [false, `líneas a revisar: ${noOk} (esperadas ${caso.lineas_revisar_esperadas})`, ocs];
  }
  if (caso.confirmar_r07) {
    ocs.forEach((oc) => oc.lineas.forEach((ln) => {
      if (!M.esOk(ln.estado) && ln.candidatos.length === 1 && ln.motivos.some((m) => m.codigo === 'R07')) {
        M.elegirCandidato(oc, ln.n, ln.candidatos[0].material, maestro);
      }
    }));
  }
  const codigos = new Set();
  ocs.forEach((oc) => { oc.motivos.forEach((m) => codigos.add(m.codigo)); oc.lineas.forEach((ln) => ln.motivos.forEach((m) => codigos.add(m.codigo))); });
  const faltan = (caso.motivos || []).filter((c) => !codigos.has(c));
  if (faltan.length) return [false, `faltan motivos ${faltan.join(', ')} (aparecen: ${[...codigos].sort().join(', ')})`, ocs];
  if (caso.bloqueada !== undefined && caso.bloqueada !== null) {
    for (const oc of ocs) {
      if (M.ocBloqueada(oc) !== caso.bloqueada) return [false, `OC ${oc.cabecera.oc || '?'} bloqueo = ${M.ocBloqueada(oc)}`, ocs];
    }
  }
  if (!caso.esperado) return [true, `${noOk} líneas marcadas para revisión${caso.motivos ? ' · motivos ' + caso.motivos.join(', ') : ''}`, ocs];

  const obtenido = M.generarCsv(ocs).contenido;
  const esperado = fs.readFileSync(ruta(caso.esperado)).toString('utf8');
  if (obtenido !== esperado) {
    const a = esperado.split('\r\n');
    const b = obtenido.split('\r\n');
    const dif = [];
    for (let i = 0; i < Math.max(a.length, b.length) && dif.length < 8; i++) {
      if (a[i] !== b[i]) dif.push(`  fila ${i + 1}\n    esperado: ${a[i]}\n    obtenido: ${b[i]}`);
    }
    return [false, `CSV distinto (${b.length} filas, esperadas ${a.length})\n${dif.join('\n')}`, ocs];
  }

  // Flujo completo: la persona deja fuera lo que sigue en revisión, confirma y queda todo registrado.
  ocs.forEach((oc) => { if (M.pendientes(oc).length && oc.lineas.some(M.vaAlCsv)) M.noCargarPendientes(oc); });
  const res = motor.confirmar(M.copiar(ocs), 'pruebas@orderhub');
  if (res.csv_contenido !== esperado) return [false, 'confirmar() produjo otro CSV que generarCsv()', ocs];
  if (!res.verificacion.ok) return [false, 'el verificador rechazó el CSV: ' + res.verificacion.resumen, ocs];
  if (hojas.datos.Pedidos.length < ocs.length) return [false, 'no se registraron las OC en «Pedidos»', ocs];
  // Reprocesar la misma OC después de confirmarla debe quedar bloqueado (V02).
  const otra = motor.analizar(await E.lectura(M, ruta(caso.entradas[0])), caso.cliente);
  if (!otra.every((oc) => oc.motivos.some((m) => m.codigo === 'V02'))) return [false, 'reprocesar no quedó bloqueado (V02)', ocs];
  return [true, `CSV idéntico byte a byte · ${res.verificacion.resumen}`, ocs];
}

async function main() {
  if (!fs.existsSync(PAQUETE)) {
    console.error(`No encuentro el paquete del challenge en ${PAQUETE}. Defina ORDERHUB_PAQUETE.`);
    process.exit(2);
  }
  const M = E.cargarMotor();
  const contratos = {};
  Object.values(M.CONTRATOS_BASE).forEach((c) => { contratos[c.cliente] = M.normalizarContrato(c); });
  const hayLogistico = fs.existsSync(LOGISTICOS);
  const maestros = { oficial: nuevoMaestro(M, false), logistico: hayLogistico ? nuevoMaestro(M, true) : null };
  const casos = yaml.load(fs.readFileSync(path.join(RAIZ, 'golden', 'casos.yaml'), 'utf8'))
    .filter((c) => !(c.requiere || []).includes('google') && (hayLogistico || !c.datos_logisticos));
  let ok = 0;
  const soloId = process.argv[2];
  for (const caso of casos) {
    if (soloId && caso.id !== soloId) continue;
    let r;
    try { r = await ejecutarCaso(M, caso, contratos, maestros); } catch (e) { r = [false, `${e.name}: ${e.message}`]; }
    if (r[0]) ok++;
    console.log(`${r[0] ? '✅' : '❌'} ${caso.id} — ${r[1]}`);
    if (soloId && r[2] && process.env.DETALLE) {
      r[2].forEach((oc) => oc.lineas.filter((ln) => !M.esOk(ln.estado)).forEach((ln) =>
        console.log(`   línea ${ln.n} ${ln.estado} ${ln.ean || ln.codigo_cliente || ln.material_impreso} «${ln.descripcion}» ${ln.motivos.map((m) => m.codigo).join(',')}`)));
    }
  }
  const total = soloId ? 1 : casos.length;
  console.log(`\n${ok}/${total} casos OK${hayLogistico ? '' : ' (sin Datos logísticos: los casos que lo usan no corren)'}`);
  process.exit(ok === total ? 0 : 1);
}

main();
