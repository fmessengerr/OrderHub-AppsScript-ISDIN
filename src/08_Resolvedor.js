/**
 * Resolvedor: asigna material y destino (réplica de resolvedor.py). Modifica la OC en el lugar.
 *
 * PRODUCTO (por línea):
 *   1. Equivalencia aprendida (cliente, llave, valor) → material ⇒ OK_APRENDIDO
 *   2. Cada llave del contrato, en orden: maestro.buscar(llave, valor, lista del cliente)
 *   3. Todas apuntan al mismo material → OK_AUTO · distintos → REVISAR_CONFLICTO con mensaje claro ·
 *      ninguno → SIN_CRUCE con hasta 3 sugerencias por similitud (NUNCA se asigna material en SIN_CRUCE).
 *      Material impreso distinto no es conflicto si EAN o código cliente cruzan (criterio ISDIN Q7): advertencia R01.
 *   3b. Sin cruce en el maestro comercial → Datos logísticos (R07): solo sugiere, lo confirma una persona.
 * DESTINO (OC): UNICO / MAPA / TEXTO, SIEMPRE validado contra los destinos del solicitante (corrige el bug B1).
 *   Si no se resuelve → destino_id null (el validador emite V10 BLOQUEA). Nunca se inventa.
 */

var CONFLICTO_AMBIGUO = 'código ambiguo en el maestro';
var SCORE_MINIMO = 80;
var MAX_CANDIDATOS = 3;
var FORMA_MATERIAL = /^(\d{9}|\d{12})$/;
var NOMBRE_LLAVE = {
  ean: 'el EAN',
  codigo_cliente: 'el código del cliente',
  product_id: 'el Product ID',
  material_impreso: 'el material impreso',
};

/** Forma canónica de un valor de llave (la misma que usan las equivalencias aprendidas). */
function normalizarLlave(llave, valor) {
  return llave === 'codigo_cliente' ? codigo(valor) : textoId(valor);
}

/** `equivalencias`: { "CLIENTE|llave|valor": material }. */
function resolver(oc, contrato, maestro, equivalencias) {
  if (!oc.solicitante) oc.solicitante = contrato.solicitante;
  resolverLineas(oc, contrato, maestro, equivalencias);
  resolverDestino_(oc, contrato, maestro);
  return oc;
}

/** Solo las líneas (las decisiones de una persona no se tocan). */
function resolverLineas(oc, contrato, maestro, equivalencias) {
  oc.lineas.forEach(function (ln) {
    if (ESTADOS_DEL_USUARIO.indexOf(ln.estado) < 0) resolverLinea_(ln, contrato, maestro, equivalencias || {});
  });
  return oc;
}

function claveEquivalencia(cliente, llave, valor) {
  return cliente + '|' + llave + '|' + valor;
}

// ------------------------------------------------------------------ producto
function reiniciar_(ln) {
  ln.material = null;
  ln.via = null;
  ln.descriptor_maestro = '';
  ln.candidatos = [];
  ln.conflicto = null;
  ln.estado = ESTADO.PENDIENTE;
  ln.motivos = ln.motivos.filter(function (m) { return m.codigo[0] !== 'R'; });
}

function resolverLinea_(ln, contrato, maestro, equivalencias) {
  reiniciar_(ln);

  // 1. Equivalencia aprendida
  for (var i = 0; i < contrato.llaves.length; i++) {
    var llave = contrato.llaves[i];
    var valor = normalizarLlave(llave, ln[llave]);
    var aprendido = valor ? equivalencias[claveEquivalencia(contrato.cliente, llave, valor)] : null;
    if (aprendido && maestro.existeMaterial(aprendido)) {
      asignar_(ln, maestro, aprendido, 'aprendida', ESTADO.OK_APRENDIDO);
      return;
    }
  }

  // 2. Cruce por cada llave disponible, en el orden del contrato
  var cruces = [];   // [llave, valor, materiales]
  contrato.llaves.forEach(function (k) {
    var v = ln[k];
    var materiales = maestro.buscar(k, v, contrato.lista_maestro);
    if (materiales.length) cruces.push([k, v, materiales]);
  });

  // El material impreso suele ser antiguo: solo decide si ninguna otra llave cruzó.
  var fuertes = cruces.filter(function (c) { return c[0] !== 'material_impreso'; });
  var impreso = cruces.filter(function (c) { return c[0] === 'material_impreso'; });
  var decisivas = fuertes.length ? fuertes : impreso;
  if (!decisivas.length && cruceLogistico_(ln, maestro)) return;
  if (!decisivas.length) {
    ln.estado = ESTADO.SIN_CRUCE;
    ln.candidatos = candidatosPorSimilitud_(ln.descripcion, maestro);
    var buscados = contrato.llaves.filter(function (k) { return ln[k]; })
      .map(function (k) { return NOMBRE_LLAVE[k] + ' ' + ln[k]; });
    var accion;
    if (!ln.candidatos.length) {
      accion = 'Asigne el material u omita la línea.';
    } else if (ln.material_impreso && FORMA_MATERIAL.test(ln.material_impreso)) {
      accion = 'Ojo: el cliente imprimió el material ' + ln.material_impreso + ', que no existe en el maestro; ' +
        'las sugerencias son productos parecidos con otro código. Confírmelo con el cliente antes de elegir una, ' +
        'o omita la línea.';
    } else {
      accion = 'Elija una de las sugerencias, asigne el material u omita la línea.';
    }
    ln.motivos.push(motivo('R04', SEVERIDAD.REVISAR, 'El producto no está en el maestro (se buscó ' +
      (buscados.join(', ') || 'sin códigos en la OC') + '). ' + accion));
    return;
  }

  // 3. Reunir: las llaves únicas fijan el material; las ambiguas solo pueden confirmarlo.
  var unicas = decisivas.filter(function (c) { return c[2].length === 1; });
  var ambiguas = decisivas.filter(function (c) { return c[2].length > 1; });
  var distintos = [];
  unicas.forEach(function (c) { if (distintos.indexOf(c[2][0]) < 0) distintos.push(c[2][0]); });

  if (distintos.length > 1) {
    marcarConflicto_(ln, maestro, unicas, mensajeConflicto_(unicas, maestro));
    return;
  }
  if (!distintos.length) {
    marcarConflicto_(ln, maestro, ambiguas, CONFLICTO_AMBIGUO + ': ' + NOMBRE_LLAVE[ambiguas[0][0]] + ' ' +
      ambiguas[0][1] + ' corresponde a varios productos');
    return;
  }
  var material = distintos[0];
  var incompatibles = ambiguas.filter(function (c) { return c[2].indexOf(material) < 0; });
  if (incompatibles.length) {
    var todos = unicas.concat(incompatibles);
    marcarConflicto_(ln, maestro, todos, mensajeConflicto_(todos, maestro));
    return;
  }

  asignar_(ln, maestro, material, unicas[0][0], ESTADO.OK_AUTO);
  // Solo se avisa si lo impreso parece un material: en Paris/Ripley la misma columna trae PRODUCT ID (1310, 2970).
  if (fuertes.length && ln.material_impreso && ln.material_impreso !== material && FORMA_MATERIAL.test(ln.material_impreso)) {
    var otro = maestro.productos[ln.material_impreso];
    var detalle = otro ? 'que en el maestro es otro producto (' + otro.descriptor + ')' : 'probablemente un código antiguo';
    ln.motivos.push(motivo('R01', SEVERIDAD.INFO, 'La OC informa el material ' + ln.material_impreso + ', ' + detalle +
      '. Se usa el del maestro según ' + NOMBRE_LLAVE[fuertes[0][0]] + ': ' + material + '.'));
  }
}

/** Datos logísticos de ISDIN: solo si el maestro comercial no cruzó. Nunca se aprueba sola. */
function cruceLogistico_(ln, maestro) {
  var fuertes = [];
  ['ean', 'product_id'].forEach(function (k) {
    var m = maestro.buscarLogistico(k, ln[k]);
    if (m.length) fuertes.push([k, ln[k], m]);
  });
  var impreso = maestro.buscarLogistico('material_impreso', ln.material_impreso);
  if (!fuertes.length && !impreso.length) return false;
  var unicos = [];
  fuertes.forEach(function (c) { if (c[2].length === 1 && unicos.indexOf(c[2][0]) < 0) unicos.push(c[2][0]); });
  var ambiguos = fuertes.filter(function (c) { return c[2].length > 1; });
  if (unicos.length === 1 && !ambiguos.some(function (c) { return c[2].indexOf(unicos[0]) < 0; })) {
    var material = unicos[0];
    var cruce = fuertes.filter(function (c) { return c[2].length === 1 && c[2][0] === material; })[0];
    var descriptor = maestro.productos[material].descriptor;
    ln.estado = ESTADO.REVISAR_CONFLICTO;
    ln.conflicto = 'No está en el maestro comercial. En los Datos logísticos de ISDIN, ' + NOMBRE_LLAVE[cruce[0]] + ' ' +
      cruce[1] + ' corresponde a ' + material + ' (' + descriptor + '). Confirme que es el material vigente.';
    ln.candidatos = [{ material: material, descripcion: descriptor, via: cruce[0] + ' · datos logísticos', score: 1 }];
    ln.motivos.push(motivo('R07', SEVERIDAD.REVISAR, 'Sugerido desde los Datos logísticos de ISDIN por ' +
      NOMBRE_LLAVE[cruce[0]] + ' ' + cruce[1] + ': ' + material + ' (' + descriptor + '). Falta que una persona lo confirme.'));
    return true;
  }
  var candidatos = [];
  fuertes.forEach(function (c) { c[2].forEach(function (m) { if (candidatos.indexOf(m) < 0) candidatos.push(m); }); });
  impreso.forEach(function (m) { if (candidatos.indexOf(m) < 0) candidatos.push(m); });
  candidatos.sort();
  var mensaje;
  if (fuertes.length) {
    mensaje = 'No está en el maestro comercial y en los Datos logísticos de ISDIN hay más de un material: ' +
      fuertes.map(function (c) { return NOMBRE_LLAVE[c[0]] + ' ' + c[1] + ' corresponde a ' + c[2].slice().sort().join(', '); }).join('; ') +
      '. Suelen ser versiones del mismo producto: elija el vigente.';
  } else {
    mensaje = 'No está en el maestro comercial; el cliente imprimió el material ' + ln.material_impreso + ', que existe ' +
      'en los Datos logísticos de ISDIN. Confirme que es el vigente antes de usarlo.';
  }
  ln.estado = ESTADO.REVISAR_CONFLICTO;
  ln.conflicto = mensaje;
  ln.candidatos = candidatos.map(function (m) {
    return { material: m, descripcion: maestro.productos[m].descriptor, via: 'datos logísticos', score: 1 };
  });
  return true;
}

function asignar_(ln, maestro, material, via, estado) {
  ln.material = material;
  ln.via = via;
  ln.estado = estado;
  ln.descriptor_maestro = maestro.productos[material].descriptor;
}

function marcarConflicto_(ln, maestro, cruces, mensaje) {
  ln.estado = ESTADO.REVISAR_CONFLICTO;
  ln.conflicto = mensaje;
  var vistos = {};
  cruces.forEach(function (c) {
    c[2].slice().sort().forEach(function (m) {
      if (vistos[m]) return;
      vistos[m] = true;
      ln.candidatos.push({ material: m, descripcion: maestro.productos[m].descriptor, via: c[0], score: 1 });
    });
  });
}

function mensajeConflicto_(cruces, maestro) {
  function producto(materiales) {
    return materiales.slice().sort().map(function (m) { return m + ' (' + maestro.productos[m].descriptor + ')'; }).join(' o ');
  }
  var texto = cruces.map(function (c) {
    if (c[0] === 'material_impreso') return 'el cliente imprimió el material ' + producto(c[2]);
    return NOMBRE_LLAVE[c[0]] + ' ' + c[1] + ' indica ' + producto(c[2]);
  }).join(', pero ');
  return texto[0].toUpperCase() + texto.slice(1) + '. Elija el producto correcto.';
}

var TAMANO_ = /(\d+(?:[.,]\d+)?)\s*(ML|GR|G|KG|L)\b/g;

/** Presentaciones que menciona un texto: "X 400 ml" → {"400ML"}, "10gr" → {"10G"}. */
function tamanos_(texto) {
  var r = {};
  var s = sinAcentos(texto).toUpperCase();
  var m;
  TAMANO_.lastIndex = 0;
  while ((m = TAMANO_.exec(s)) !== null) r[String(Number(m[1].replace(',', '.'))) + (m[2] === 'GR' ? 'G' : m[2])] = true;
  return Object.keys(r);
}

function candidatosPorSimilitud_(descripcion, maestro) {
  if (!String(descripcion || '').trim()) return [];
  var consulta = procesarTexto_(sinAcentos(descripcion));
  var encontrados = [];
  var i = 0;
  Object.keys(maestro.productos).forEach(function (mat) {
    var p = maestro.productos[mat];
    if (!p.descriptor) return;
    var score = tokenSetRatio_(consulta, procesarTexto_(sinAcentos(p.descriptor)));
    if (score >= SCORE_MINIMO) encontrados.push({ desc: p.descriptor, score: score, mat: mat, i: i++ });
  });
  encontrados.sort(function (a, b) { return b.score - a.score || a.i - b.i; });
  // Un producto de otra presentación (200 ML en vez de 400 ML) no es el mismo producto.
  var pedidos = tamanos_(descripcion);
  var compatibles = encontrados.filter(function (e) {
    if (!pedidos.length) return true;
    var t = tamanos_(e.desc);
    return !t.length || pedidos.some(function (x) { return t.indexOf(x) >= 0; });
  });
  return compatibles.slice(0, MAX_CANDIDATOS).map(function (e) {
    return { material: e.mat, descripcion: e.desc, via: 'similitud', score: Math.round(e.score) / 100 };
  });
}

// ------------------------------------------------------- similitud (como rapidfuzz)

/** utils.default_process de rapidfuzz: minúsculas y todo lo que no es letra o número → espacio. */
function procesarTexto_(s) {
  return String(s).toLowerCase().replace(/[^\p{L}\p{N}]/gu, ' ').trim();
}

function lcs_(a, b) {
  if (!a.length || !b.length) return 0;
  var prev = new Array(b.length + 1).fill(0);
  var cur = new Array(b.length + 1).fill(0);
  for (var i = 1; i <= a.length; i++) {
    for (var j = 1; j <= b.length; j++) {
      cur[j] = a[i - 1] === b[j - 1] ? prev[j - 1] + 1 : Math.max(prev[j], cur[j - 1]);
    }
    var t = prev; prev = cur; cur = t;
  }
  return prev[b.length];
}

function indel_(a, b) {
  return a.length + b.length - 2 * lcs_(a, b);
}

function normDist_(dist, total) {
  return total ? 100 - (100 * dist) / total : 100;
}

/** fuzz.token_set_ratio de rapidfuzz 3.x (textos ya procesados). */
function tokenSetRatio_(s1, s2) {
  if (!s1 || !s2) return 0;
  var a = {};
  var b = {};
  s1.split(/\s+/).filter(Boolean).forEach(function (t) { a[t] = true; });
  s2.split(/\s+/).filter(Boolean).forEach(function (t) { b[t] = true; });
  var ta = Object.keys(a);
  var tb = Object.keys(b);
  if (!ta.length || !tb.length) return 0;
  var inter = ta.filter(function (t) { return b[t]; });
  var dab = ta.filter(function (t) { return !b[t]; }).sort();
  var dba = tb.filter(function (t) { return !a[t]; }).sort();
  if (inter.length && (!dab.length || !dba.length)) return 100;
  var ab = dab.join(' ');
  var ba = dba.join(' ');
  var sectLen = inter.join(' ').length;
  var sectAb = sectLen + (sectLen ? 1 : 0) + ab.length;
  var sectBa = sectLen + (sectLen ? 1 : 0) + ba.length;
  var resultado = normDist_(indel_(ab, ba), sectAb + sectBa);
  if (!sectLen) return resultado;
  var r1 = normDist_((sectLen ? 1 : 0) + ab.length, sectLen + sectAb);
  var r2 = normDist_((sectLen ? 1 : 0) + ba.length, sectLen + sectBa);
  return Math.max(resultado, r1, r2);
}

// ------------------------------------------------------------------- destino
function resolverDestino_(oc, contrato, maestro) {
  oc.motivos = oc.motivos.filter(function (m) { return m.codigo[0] !== 'R'; });
  var regla = contrato.destino;
  var validos = {};
  var ordenValidos = [];
  maestro.destinosDe(oc.solicitante || '').forEach(function (d) {
    if (!validos[d.id_destino]) { validos[d.id_destino] = d; ordenValidos.push(d.id_destino); }
  });
  var destino = null;

  if (regla.modo === 'UNICO') {
    destino = textoId(regla.id_destino);
  } else if (regla.modo === 'MAPA') {
    var campo = regla.campo || 'codigo_local';
    var valor = campo in oc.cabecera ? oc.cabecera[campo] : oc.cabecera.extra[campo];
    var mapa = {};
    Object.keys(regla.mapa).forEach(function (k) { mapa[codigo(k)] = regla.mapa[k]; });
    destino = valor ? textoId(mapa[codigo(valor)]) : null;
    if (destino === null) destino = unicoDestino_(oc, validos, ordenValidos, valor || 'sin código');
    if (destino === null && regla.por_defecto) {
      destino = textoId(regla.por_defecto);
      oc.motivos.push(motivo('R03', SEVERIDAD.REVISAR, 'El local «' + (valor || 'sin código') + '» no está en el mapa ' +
        'de destinos; se propone el destino por defecto ' + destino + '. Confírmelo antes de generar el pedido.'));
    }
  } else if (regla.modo === 'TEXTO') {
    var texto = String(oc.cabecera.destino_texto || '').trim();
    destino = destinoPorPalabraClave_(texto, regla.mapa);
    if (destino === null && texto) destino = destinoPorTexto_(texto, ordenValidos.map(function (k) { return validos[k]; }));
    if (destino === null) destino = unicoDestino_(oc, validos, ordenValidos, texto || 'sin indicación');
    if (destino === null && regla.por_defecto) {
      destino = textoId(regla.por_defecto);
      oc.motivos.push(motivo('R05', SEVERIDAD.REVISAR, 'La OC no indica a cuál de los ' + ordenValidos.length +
        ' destinos del cliente va («' + (texto || 'sin indicación') + '»): se propone el habitual. Confírmelo o elija ' +
        'otro en Exportar.'));
    }
  }

  if (destino && !validos[destino]) {
    oc.motivos.push(motivo('R02', SEVERIDAD.INFO, 'El destino ' + destino + ' no pertenece al cliente (solicitante ' +
      oc.solicitante + '); no se usará.'));
    destino = null;
  }
  oc.destino_id = destino;
  oc.destino_nombre = destino ? validos[destino].nombre_destino : '';
}

/** Criterio ISDIN (Q3): si el destino no cruza pero el cliente tiene UN solo destino en Destinatarios, se usa ese. */
function unicoDestino_(oc, validos, orden, indicado) {
  if (orden.length !== 1) return null;
  var unico = orden[0];
  oc.motivos.push(motivo('R06', SEVERIDAD.INFO, 'El destino de la OC («' + indicado + '») no está en Destinatarios; ' +
    'se usa el único destino del cliente (' + validos[unico].nombre_destino + ').'));
  return unico;
}

function destinoPorPalabraClave_(texto, mapa) {
  var normal = espaciosSimples(sinAcentos(texto).toLowerCase());
  var claves = Object.keys(mapa);
  for (var i = 0; i < claves.length; i++) {
    var buscada = espaciosSimples(sinAcentos(claves[i]).toLowerCase());
    if (buscada && normal.indexOf(buscada) >= 0) return textoId(mapa[claves[i]]);
  }
  return null;
}

/** Solo acepta un destino si el texto lo identifica sin dudas (un único mejor puntaje ≥ 90). */
function destinoPorTexto_(texto, destinos) {
  var puntajes = destinos.map(function (d) {
    return [tokenSetRatio_(procesarTexto_(texto), procesarTexto_(d.nombre_destino)), d.id_destino];
  }).sort(function (a, b) { return b[0] - a[0] || (b[1] > a[1] ? 1 : b[1] < a[1] ? -1 : 0); });
  if (!puntajes.length || puntajes[0][0] < 90) return null;
  if (puntajes.length > 1 && puntajes[1][0] === puntajes[0][0]) return null;
  return puntajes[0][1];
}
