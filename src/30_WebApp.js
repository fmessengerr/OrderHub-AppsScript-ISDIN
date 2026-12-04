/**
 * App web de Order Hub (HtmlService) y funciones que la página llama con google.script.run.
 *
 * La página guarda las OC en revisión (JSON) y el servidor aplica cada decisión con 10_Decisiones.js y vuelve a validar:
 * la página nunca decide un estado por su cuenta. Al confirmar, el servidor revalida todo antes de generar el CSV.
 * Las funciones terminadas en «_» son privadas (google.script.run no puede llamarlas).
 */

function doGet() {
  verificarAcceso_();
  return HtmlService.createTemplateFromFile('Index').evaluate()
    .setTitle('Order Hub · ISDIN')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.DEFAULT);
}

/** Incluye otro archivo HTML en la plantilla: <?!= incluir('Estilos') ?>. */
function incluir(nombre) {
  return HtmlService.createHtmlOutputFromFile(nombre).getContent();
}

/** Código de agruparLineasPdf para la página: el navegador arma las líneas del PDF con la MISMA función del motor. */
function fuenteLineasPdf() {
  return agruparLineasPdf.toString();
}

function resultado_(fn) {
  try {
    verificarAcceso_();
    return { ok: true, datos: fn() };
  } catch (e) {
    console.error(e && e.stack ? e.stack : e);
    return { ok: false, error: e && e.message ? e.message : String(e) };
  }
}

// --------------------------------------------------------------------------- contexto de validación (caché 30 s)

function contexto_(repo) {
  var c = cacheLeer_('contexto_v1');
  if (c) return c;
  repo = repo || repositorio_();
  c = { ocs_registradas: repo.ocsRegistradas(), hashes_procesados: repo.hashesProcesados() };
  cacheGuardar_('contexto_v1', c, 30);
  return c;
}

function olvidarContexto_() {
  cacheBorrar_('contexto_v1');
}

function revalidar_(oc, motor) {
  var contrato = contratoParaOC(motor.contratos, oc);
  validar(oc, contrato, motor.maestro, contexto_(motor.repo));
  return oc;
}

function conResumen_(ocs) {
  return ocs.map(function (oc) { return { oc: oc, resumen: resumenOC(oc) }; });
}

// --------------------------------------------------------------------------- inicio

function apiInicio() {
  return resultado_(function () {
    var configurado = !!propiedades_().getProperty('SHEET_ID');
    var r = { usuario: usuarioActual_(), configurado: configurado, hoy: hoyISO_() };
    if (!configurado) return r;
    var motor = motor_();
    r.clientes = Object.keys(motor.contratos).sort().map(function (k) {
      var c = motor.contratos[k];
      return { cliente: c.cliente, alias: c.alias, solicitante: c.solicitante, pedir: c.pedir_al_usuario, oai: !!c.reglas.oai,
        lector: c.lector, ext: c.huella.ext };
    });
    r.productos = Object.keys(motor.maestro.productos).map(function (m) {
      var p = motor.maestro.productos[m];
      return [m, p.descriptor, p.ean || '', p.origen === 'logistico' ? 1 : 0];
    });
    r.destinos = {};
    motor.maestro.destinatarios.forEach(function (d) {
      var lista = r.destinos[d.id_origen] || (r.destinos[d.id_origen] = []);
      if (!lista.some(function (x) { return x.id === d.id_destino; })) lista.push({ id: d.id_destino, nombre: d.nombre_destino });
    });
    var origenes = {};
    motor.maestro.destinatarios.forEach(function (d) { if (!origenes[d.id_origen]) origenes[d.id_origen] = d.nombre_origen; });
    r.origenes = Object.keys(origenes).map(function (k) { return { id: k, nombre: origenes[k] }; })
      .sort(function (a, b) { return a.nombre < b.nombre ? -1 : 1; });
    r.listas = Object.keys(motor.maestro.porCodigoCliente).sort();
    r.contratos = motor.contratos;
    r.bandeja = listarBandeja_();
    r.carpeta = carpeta_('FOLDER_RAIZ').getUrl();
    r.planilla = libro_().getUrl();
    r.gmail_auto = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'leerCorreosOC'; });
    r.logistico = motor.maestro.tieneLogistico();
    return r;
  });
}

function apiBandeja() {
  return resultado_(listarBandeja_);
}

/** Sube un archivo (base64) a la bandeja. Devuelve el ítem de la bandeja. */
function apiSubir(nombre, base64, tipo) {
  return resultado_(function () {
    var blob = Utilities.newBlob(Utilities.base64Decode(base64), tipo || 'application/octet-stream', nombre);
    var f = guardarEnBandeja_(nombre, blob);
    return { id: f.getId(), nombre: f.getName(), ext: extension(f.getName()), tamano: f.getSize(),
      fecha: f.getDateCreated().toISOString(), url: f.getUrl(), admitido: true };
  });
}

/** Texto pegado (cuerpo de un correo, una tabla copiada) → un .txt en la bandeja. */
function apiSubirTexto(texto, titulo) {
  return resultado_(function () {
    if (!String(texto || '').trim()) throw new Error('No hay texto para agregar.');
    var base = String(titulo || '').replace(/[^\w\- áéíóúñÁÉÍÓÚÑ]+/g, '').trim().slice(0, 60) ||
      'Texto pegado ' + Utilities.formatDate(new Date(), ZONA_HORARIA, 'dd-MM HH.mm.ss');
    var f = guardarEnBandeja_(base + '.txt', Utilities.newBlob(texto, 'text/plain', base + '.txt'));
    return { id: f.getId(), nombre: f.getName(), ext: 'txt', tamano: f.getSize(), fecha: f.getDateCreated().toISOString(),
      url: f.getUrl(), admitido: true };
  });
}

function enCarpeta_(archivo, claves) {
  var padres = archivo.getParents();
  var ids = claves.map(function (k) { return config_(k); });
  while (padres.hasNext()) if (ids.indexOf(padres.next().getId()) >= 0) return true;
  return false;
}

/** Contenido de un PDF de la bandeja (para que el navegador lo lea con pdf.js). Solo archivos de Order Hub. */
function apiPdfBase64(id) {
  return resultado_(function () {
    var f = DriveApp.getFileById(id);
    if (!enCarpeta_(f, ['FOLDER_BANDEJA', 'FOLDER_PROCESADOS'])) throw new Error('El archivo no está en la bandeja de Order Hub.');
    return Utilities.base64Encode(f.getBlob().getBytes());
  });
}

function apiQuitarDeBandeja(id) {
  return resultado_(function () {
    var f = DriveApp.getFileById(id);
    if (!enCarpeta_(f, ['FOLDER_BANDEJA'])) throw new Error('El archivo no está en la bandeja de Order Hub.');
    f.setTrashed(true);       // queda en la papelera de Drive (se puede recuperar)
    return true;
  });
}

// --------------------------------------------------------------------------- análisis

/**
 * Analiza un archivo de la bandeja. `cliente` null = detectar. `lineasPdf`: líneas del PDF leídas en el navegador.
 * Si no se reconoce el cliente devuelve {deteccion} para que la página pregunte.
 */
function apiAnalizar(id, cliente, lineasPdf) {
  return resultado_(function () {
    var motor = motor_();
    var lectura = leerArchivoDrive_(id, lineasPdf);
    var elegido = cliente || motor.detectar(lectura);
    if (!elegido) {
      return { ocs: [], sin_cliente: true, nombre: lectura.nombre,
        deteccion: motor.explicarDeteccion(lectura).slice(0, 5).map(function (d) {
          return { cliente: d.cliente, alias: d.alias, motivo: d.motivo, puntaje: d.puntaje };
        }) };
    }
    var ocs;
    try {
      ocs = motor.analizar(lectura, elegido);
    } catch (e) {
      registrarCargas_([[ahora_().iso, elegido, lectura.nombre, 'App', 'Error', '', e.message]]);
      throw e;
    }
    registrarCargas_([[ahora_().iso, elegido, lectura.nombre, 'App', 'Leída',
      ocs.map(function (o) { return o.cabecera.oc || 'sin número'; }).join(', '), '']]);
    return { ocs: conResumen_(ocs), nombre: lectura.nombre, ocr: !!lectura.ocr };
  });
}

/** V04 entre archivos: la misma OC en dos archivos del lote. */
function apiLote(ocs) {
  return resultado_(function () {
    ocs.forEach(function (oc) { oc.motivos = oc.motivos.filter(function (m) { return m.codigo !== 'V04'; }); });
    marcarDuplicadasEntreArchivos(ocs);
    return conResumen_(ocs);
  });
}

/**
 * Aplica una decisión de Facturación sobre una OC y la revalida.
 * accion: corregir {n, material, cantidad, recordar} · elegir {n, material, recordar} · cantidad {n, cantidad} ·
 *         aceptar {n} · omitir {n, motivo} · deshacer {n} · no_cargar {} · cabecera {oc, fecha, oai} · destino {id}
 */
function apiDecidir(oc, accion, a) {
  return resultado_(function () {
    var motor = motor_();
    var contrato = contratoParaOC(motor.contratos, oc);
    a = a || {};
    var extra = null;
    if (accion === 'corregir') corregirLinea(oc, a.n, a.material, a.cantidad, motor.maestro, a.recordar);
    else if (accion === 'elegir') elegirCandidato(oc, a.n, a.material, motor.maestro, a.recordar);
    else if (accion === 'cantidad') editarCantidad(oc, a.n, a.cantidad);
    else if (accion === 'aceptar') aceptarCantidad(oc, a.n);
    else if (accion === 'omitir') omitirLinea(oc, a.n, a.motivo);
    else if (accion === 'no_cargar') extra = noCargarPendientes(oc);
    else if (accion === 'cabecera') completarCabeceraOC(oc, a.oc === undefined ? null : a.oc, a.fecha || null, a.oai === undefined ? null : a.oai);
    else if (accion === 'destino') elegirDestino(oc, a.id, motor.maestro);
    else if (accion === 'deshacer') {
      var ln = lineaN_(oc, a.n);
      ln.estado = ESTADO.PENDIENTE;
      ln.cantidad = entero(ln.cantidad_texto, contrato.numero_formato);
      ln.recordar_equivalencia = false;
      ln.motivos = ln.motivos.filter(function (m) { return m.codigo[0] !== 'U'; });
      resolverLineas(oc, contrato, motor.maestro, motor.repo.equivalencias());
    } else {
      throw new Error('Acción desconocida: ' + accion);
    }
    revalidar_(oc, motor);
    return { oc: oc, resumen: resumenOC(oc), extra: extra };
  });
}

function prepararParaExportar_(ocs, motor) {
  var contexto = { ocs_registradas: motor.repo.ocsRegistradas() };
  ocs.forEach(function (oc) {
    var contrato = contratoParaOC(motor.contratos, oc);
    oc.solicitante = contrato.solicitante;
    resolverLineas(oc, contrato, motor.maestro, motor.repo.equivalencias());
    validar(oc, contrato, motor.maestro, contexto);
  });
  marcarDuplicadasEntreArchivos(ocs);
}

/** Lo que irá a SAP, sin guardar nada (un CSV por cliente). */
function apiVistaPrevia(ocs) {
  return resultado_(function () {
    var motor = motor_();
    prepararParaExportar_(ocs, motor);
    return { vistas: vistaPrevia(ocs, motor.contratos, motor.maestro), ocs: conResumen_(ocs) };
  });
}

/** Confirma las OC listas (un CSV por cliente), guarda el CSV en Drive y escribe los registros. */
function apiConfirmar(ocs) {
  return resultado_(function () {
    var lock = LockService.getScriptLock();
    if (!lock.tryLock(30000)) throw new Error('Otra persona está generando un CSV en este momento. Intente de nuevo en unos segundos.');
    try {
      olvidarContexto_();
      var motor = motor_();
      var usuario = usuarioActual_();
      var porCliente = {};
      var orden = [];
      var noConfirmadas = {};
      ocs.forEach(function (oc) {
        var lista = listaParaConfirmar(oc);
        if (!lista[0]) { noConfirmadas[oc.cabecera.oc || oc.archivo.nombre] = lista[1]; return; }
        if (!porCliente[oc.cliente]) { porCliente[oc.cliente] = []; orden.push(oc.cliente); }
        porCliente[oc.cliente].push(oc);
      });
      var guardados = [];
      orden.forEach(function (cliente) {
        try {
          var r = motor.confirmar(porCliente[cliente], usuario);
          guardados.push({ cliente: cliente, csv_nombre: r.csv_nombre, url_csv: r.url_csv, contenido: r.csv_contenido,
            verificacion: r.verificacion.resumen, ocs: r.ocs_guardadas, pedidos: r.pedidos.length });
        } catch (e) {
          porCliente[cliente].forEach(function (oc) { noConfirmadas[oc.cabecera.oc || oc.archivo.nombre] = cliente + ': ' + e.message; });
        }
      });
      return { guardados: guardados, no_confirmadas: noConfirmadas, no_cargadas: filasNoCargadas(ocs) };
    } finally {
      olvidarContexto_();
      lock.releaseLock();
    }
  });
}

// --------------------------------------------------------------------------- historial y destinos

function apiHistorial() {
  return resultado_(function () {
    var hojas = new HojasSheets(libro_());
    var log = hojas.leer(HOJA.LOG).sort(function (a, b) { return a.fecha < b.fecha ? 1 : -1; });
    var repo = new Repositorio(hojas, null);
    var anuladas = repo.anulaciones();
    var registradas = repo.ocsRegistradas();
    var total = { ocs: 0, lineas: 0, auto: 0, manual: 0, omitidas: 0 };
    log.forEach(function (f) {
      if (!f.csv) return;
      total.ocs++;
      total.lineas += Number(f.n_lineas) || 0;
      total.auto += Number(f.n_auto) || 0;
      total.manual += Number(f.n_manual) || 0;
      total.omitidas += Number(f.n_omitidas) || 0;
    });
    return {
      filas: log.slice(0, 300).map(function (f) {
        var k = f.cliente + '|' + f.oc;
        return { fecha: f.fecha, usuario: f.usuario, cliente: f.cliente, oc: f.oc, archivo: f.archivo, n_lineas: f.n_lineas,
          n_auto: f.n_auto, n_manual: f.n_manual, n_omitidas: f.n_omitidas, pedidos: f.pedidos_sap, csv: f.csv,
          anulada: !!anuladas[k] && !registradas[k], vigente: !!registradas[k] };
      }),
      total: total,
      cargas: hojas.leer(HOJA.CARGAS).sort(function (a, b) { return a.fecha < b.fecha ? 1 : -1; }).slice(0, 100),
    };
  });
}

/** La OC vuelve a poder cargarse (V02 deja de bloquearla). El CSV y el registro anteriores se conservan. */
function apiAnular(cliente, oc, motivoTexto) {
  return resultado_(function () {
    motivoTexto = espaciosSimples(motivoTexto || '');
    if (!motivoTexto) throw new Error('Escriba por qué se anula la exportación (queda en el registro de auditoría).');
    var repo = repositorio_();
    if (!repo.ocsRegistradas()[cliente + '|' + oc]) throw new Error('La OC ' + oc + ' de ' + cliente + ' no está registrada como cargada a SAP.');
    repo.anular(cliente, oc, motivoTexto, usuarioActual_());
    olvidarContexto_();
    return true;
  });
}

/** Facturación crea un destino que no está en Destinatarios (Q&A ISDIN 04/11). Queda solo para ese cliente. */
function apiAgregarDestino(cliente, idDestino, nombre) {
  return resultado_(function () {
    var motor = motor_();
    var contrato = motor.contratos[cliente];
    idDestino = String(idDestino || '').trim();
    nombre = espaciosSimples(nombre || '');
    if (!/^\d{5,12}$/.test(idDestino)) throw new Error('El código de destino SAP debe tener solo dígitos (entre 5 y 12).');
    if (!nombre) throw new Error('Escriba el nombre o la dirección del destino.');
    var actuales = motor.maestro.destinosDe(contrato.solicitante);
    if (actuales.some(function (d) { return d.id_destino === idDestino; })) throw new Error('El destino ' + idDestino + ' ya existe para ' + contrato.alias + '.');
    var origen = actuales.length ? actuales[0].nombre_origen : contrato.alias;
    new HojasSheets(libro_()).anexar(HOJA.DESTINOS_AGREGADOS, CABECERAS.Destinos_Agregados,
      [[contrato.solicitante, origen, idDestino, nombre, usuarioActual_(), ahora_().iso]]);
    olvidarMaestro_();
    return { id: idDestino, nombre: nombre, solicitante: contrato.solicitante };
  });
}

function apiLeerGmail() {
  return resultado_(leerCorreosOC);
}

function apiGmailAutomatico(activar) {
  return resultado_(function () {
    if (activar) activarGmailAutomatico_(); else desactivarGmailAutomatico_();
    return !!activar;
  });
}

// --------------------------------------------------------------------------- plantillas (clientes nuevos sin programar)

/** Lo que trae un archivo (primeras filas o líneas), para armar la plantilla de un cliente nuevo. */
function apiEstructura(id, lineasPdf) {
  return resultado_(function () {
    var lectura = leerArchivoDrive_(id, lineasPdf);
    var r = { nombre: lectura.nombre, formato: lectura.formato, ocr: !!lectura.ocr };
    if (lectura.formato === 'xlsx') {
      r.hojas = lectura.hojas.map(function (h) { return { titulo: h.titulo, oculta: h.oculta, filas: h.filas.length }; });
      var doc = docDesdeHojas(lectura.hojas, null, lectura.nombre, lectura.hash_md5);
      r.filas = doc.celdas.slice(0, 40).map(function (f) { return f.map(function (v) { return v === null ? '' : String(v); }); });
      r.numeros_fila = doc.numeros_fila.slice(0, 40);
    } else if (lectura.formato === 'html' || lectura.formato === 'texto') {
      var d = lectura.formato === 'html' ? leerHtmlTabla(lectura.texto, lectura.nombre) : leerDelimitado(lectura.texto, lectura.nombre);
      r.filas = d.celdas.slice(0, 40).map(function (f) { return f.map(String); });
      r.numeros_fila = d.numeros_fila.slice(0, 40);
    } else {
      r.lineas = (lectura.lineas || []).slice(0, 120).map(function (l) { return l.texto; });
    }
    r.muestra = muestraLectura(lectura).slice(0, 4000);
    return r;
  });
}

/** Prueba una plantilla con su archivo de ejemplo, sin guardar nada. */
function apiProbarContrato(contrato, id, lineasPdf) {
  return resultado_(function () {
    var c = normalizarContrato(contrato);
    var motor = motor_();
    motor.contratos[c.cliente] = c;
    var lectura = leerArchivoDrive_(id, lineasPdf);
    var otros = {};
    Object.keys(motor.contratos).forEach(function (k) { if (k !== c.cliente) otros[k] = motor.contratos[k]; });
    var dueno = detectarCliente(lectura.nombre, muestraLectura(lectura), otros, !!lectura.ocr);
    var ocs = motor.analizar(lectura, c.cliente);
    var reconoce = detectarCliente(lectura.nombre, muestraLectura(lectura), motor.contratos, !!lectura.ocr);
    return { ocs: conResumen_(ocs), otro_cliente: dueno, se_reconoce_solo: reconoce === c.cliente };
  });
}

/** Activa la plantilla solo si lee su ejemplo sin errores y no choca con otra. Queda en la pestaña «Contratos». */
function apiGuardarContrato(contrato, id, lineasPdf) {
  return resultado_(function () {
    var c = normalizarContrato(contrato);
    var motor = motor_();
    var lectura = leerArchivoDrive_(id, lineasPdf);
    var otros = {};
    Object.keys(motor.contratos).forEach(function (k) { if (k !== c.cliente) otros[k] = motor.contratos[k]; });
    var dueno = detectarCliente(lectura.nombre, muestraLectura(lectura), otros, !!lectura.ocr);
    if (dueno) throw new Error('Este formato ya lo reconoce la plantilla de ' + dueno + '; no se guardó otra.');
    motor.contratos[c.cliente] = c;
    var ocs = motor.analizar(lectura, c.cliente);
    if (!ocs.length) throw new Error('La plantilla no leyó ninguna OC del ejemplo.');
    new HojasSheets(libro_()).anexar(HOJA.CONTRATOS, CABECERAS.Contratos,
      [[c.cliente, JSON.stringify(c), usuarioActual_(), ahora_().iso]]);
    return { cliente: c.cliente, ocs: ocs.length };
  });
}
