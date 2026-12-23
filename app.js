'use strict';
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const DEMO = CONFIG.modo === 'demo';
const EMPRESAS = {10:'COETC', 20:'COMESA', 50:'CUTCSA', 70:'UCOT'};
const CALLE = {corte:'Calle cortada', desvio:'Ómnibus desviando', siniestro:'Siniestro de tránsito', obra:'Obra en la calle', evento:'Feria, marcha o evento', agua:'Calle inundada'};
const BUS = {suciedad:'Suciedad', asientos:'Asientos rotos', vidrios:'Vidrios o ventanas', puertas:'Puertas', rampa:'Rampa o piso bajo', aire:'Aire o calefacción', luces:'Luces', maquina:'Máquina de boletos', otro:'Otro problema'};
const IC = {
  bus:'<svg viewBox="0 0 24 24"><rect x="4" y="3" width="16" height="15" rx="3"/><path d="M4 11h16M7.5 18v2.5M16.5 18v2.5M8 14.7v.1M16 14.7v.1"/></svg>',
  calle:'<svg viewBox="0 0 24 24"><path d="M3 8h18v7H3zM7 15v5M17 15v5M8 8l-4 7M14 8l-4 7M20 8l-4 7"/></svg>',
  ojo:'<svg viewBox="0 0 24 24"><path d="M12 5v9M12 18.5v.1"/></svg>'
};

/* ---------- guardado liviano en el teléfono ---------- */
const mem = {};
const guardar = (k, v) => { mem[k] = v; try { localStorage.setItem('bondi_' + k, JSON.stringify(v)); } catch {} };
const leer = (k, d) => { if (k in mem) return mem[k]; try { return JSON.parse(localStorage.getItem('bondi_' + k)) ?? d; } catch { return d; } };
let disp = leer('disp');
if (!disp) guardar('disp', disp = [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join(''));

/* ---------- red: recorridos, paradas, calles ---------- */
function decod(s) {
  let i = 0, a = 0, o = 0; const p = [];
  while (i < s.length) {
    for (const w of [0, 1]) { let h = 0, r = 0, b; do { b = s.charCodeAt(i++) - 63; r |= (b & 31) << h; h += 5; } while (b >= 32); const d = r & 1 ? ~(r >> 1) : r >> 1; w ? o += d : a += d; }
    p.push([a / 1e5, o / 1e5]);
  }
  return p;
}
const metros = (a, b) => Math.hypot((a[0] - b[0]) * 111000, (a[1] - b[1]) * 91100);
const PARADA = new Map(BASE.paradas.map(p => [p[0], {id: p[0], nom: p[1], ll: [p[2] / 1e5, p[3] / 1e5], lineas: new Set}]));
const TRAZA = {};
for (const l in BASE.lineas) for (const s of 'AB') { const r = BASE.lineas[l][s]; if (r) for (const id of r[1]) PARADA.get(id)?.lineas.add(l); }
const traza = l => TRAZA[l] ??= ['A', 'B'].filter(s => BASE.lineas[l]?.[s]).map(s => decod(BASE.lineas[l][s][0]));
const orden = (a, b) => a.localeCompare(b, 'es', {numeric: true});
const TODAS = Object.keys(BASE.lineas).sort(orden);
function lugar(ll) {
  let m = 450, n = null;
  for (const p of PARADA.values()) { const d = metros(p.ll, ll); if (d < m) { m = d; n = p.nom; } }
  return n ? 'Cerca de ' + n : 'Punto marcado en el mapa';
}
function lineasEn(ll, radio = 45) {
  return TODAS.filter(l => traza(l).some(t => {
    for (let i = 1; i < t.length; i++) {
      const ax = (t[i-1][1]-ll[1])*91100, ay = (t[i-1][0]-ll[0])*111000, dx = (t[i][1]-ll[1])*91100-ax, dy = (t[i][0]-ll[0])*111000-ay;
      const k = Math.max(0, Math.min(1, -(ax*dx+ay*dy)/((dx*dx+dy*dy)||1)));
      if (Math.hypot(ax+k*dx, ay+k*dy) < radio) return true;
    }
    return false;
  }));
}
const hace = t => { const m = Math.max(0, Math.round((Date.now() - new Date(t)) / 6e4)); return m < 1 ? 'recién' : m < 60 ? `hace ${m} min` : `hace ${Math.floor(m/60)} h`; };
const dist = m => m < 950 ? `a ${Math.max(10, Math.round(m/10)*10)} m` : `a ${(m/1000).toFixed(1).replace('.', ',')} km`;

/* ---------- mapa ---------- */
const lienzo = L.canvas({padding: .3}), dibujoCalles = L.svg({padding: .3, pane: 'tilePane'}); // las calles en SVG: el teléfono no las borra al pasar a otra app
const mapa = L.map('mapa', {zoomControl: false, minZoom: 11, maxZoom: 18, preferCanvas: true, maxBounds: [[-35.0, -56.5], [-34.66, -55.95]], maxBoundsViscosity: .8}).setView([-34.8985, -56.1735], 14);
mapa.attributionControl.setPrefix('Mapa: Leaflet').setPosition('bottomright');
let conFondo = false; // recién se saca el dibujo propio cuando el mapa de fondo cargó de verdad
if (CONFIG.mosaicos) {
  let fallas = 0; const fondo = L.tileLayer(CONFIG.mosaicos, {maxZoom: 19, className: 'mosaico', referrerPolicy: 'strict-origin-when-cross-origin', attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'});
  const cambiar = si => { if (conFondo !== si) { conFondo = si; pintarRed(); pintarFijos(); } };
  fondo.on('tileload', () => { fallas = 0; cambiar(true); }).on('tileerror', () => { if (++fallas > 5) cambiar(false); });
  setTimeout(() => fondo.addTo(mapa));
}
mapa.createPane('rotulos').style.cssText = 'z-index:450;pointer-events:none';
const RED = BASE.red.map(decod);
const color = v => { const e = document.createElement('i'); e.style.color = `var(${v})`; document.body.append(e); const c = getComputedStyle(e).color; e.remove(); return c; };
let capaRed, gRot = L.layerGroup().addTo(mapa), gRec = L.layerGroup().addTo(mapa), gPar = L.layerGroup().addTo(mapa), gAvi = L.layerGroup().addTo(mapa), gBus = L.layerGroup().addTo(mapa), gYo = L.layerGroup().addTo(mapa);
const anchoCalle = () => ({11:1.8, 12:2.2, 13:3, 14:4.5, 15:8, 16:13, 17:18, 18:24})[mapa.getZoom()] || 3;
function pintarRed() {
  capaRed?.remove(); if (conFondo) return;
  capaRed = L.polyline(RED, {renderer: dibujoCalles, color: color('--calle'), weight: anchoCalle(), interactive: false, lineCap: 'round'}).addTo(mapa);
}
const icono = (clase, html, a) => L.divIcon({className: clase, iconSize: [0, 0], html: `<span${a ? ` style="--a:${a}deg"` : ''}>${html}</span>`});
function pintarFijos() {
  gRot.clearLayers(); gPar.clearLayers();
  const z = mapa.getZoom(), v = mapa.getBounds().pad(.1);
  if (!conFondo && z >= 13) {
    const puestos = [];
    for (const [n, a, o, ang] of BASE.calles) {
      const ll = [a/1e5, o/1e5]; if (!v.contains(ll)) continue;
      const nom = BASE.callesN[n], p = mapa.latLngToContainerPoint(ll), w = nom.length * 3.6 + 14;
      const g = Math.abs(ang) * Math.PI / 180, bx = w * Math.cos(g) + 9, by = w * Math.sin(g) + 9;
      if (puestos.some(q => Math.abs(q[0]-p.x) < q[2]+bx && Math.abs(q[1]-p.y) < q[3]+by)) continue;
      puestos.push([p.x, p.y, bx, by]);
      L.marker(ll, {pane: 'rotulos', interactive: false, keyboard: false, icon: icono('rot', esc(nom), ang)}).addTo(gRot);
    }
  }
  const sel = filtro?.tipo === 'linea' ? filtro.linea : null;
  if (z >= 15 || (sel && z >= 14)) for (const p of PARADA.values()) if (v.contains(p.ll) && (!sel || p.lineas.has(sel)))
    L.circleMarker(p.ll, {renderer: lienzo, radius: z >= 16 ? 7 : 5, color: color('--azul'), weight: 2.5, fillColor: '#fff', fillOpacity: 1}).on('click', () => verParada(p.id)).addTo(gPar);
}

/* ---------- ómnibus ---------- */
let buses = [], filtro = null, ultima = 0, falla = false, yo = null;
const demoFlota = [];
if (DEMO) {
  let n = 9001;
  for (const l of ['2','17','21','60','64','76','79','103','104','109','110','115','117','121','124','125','137','142','144','145','147','156','163','169','174','180','181','183','185','187','191','195','306','316','328','370','405','427','522','CE1','D1','D10','G','L31'])
    traza(l).forEach((t, s) => {
      const ac = [0]; for (let i = 1; i < t.length; i++) ac.push(ac[i-1] + metros(t[i-1], t[i]));
      for (let k = 0; k < 3; k++) demoFlota.push({coche: n++, linea: l, s, t, ac, ini: ac.at(-1) * ((k + (n * 37 % 100) / 130) / 3), v: 3.6 + n % 5 * .5});
    });
}
function busesDemo() {
  const T = (Date.now() / 1000) % 86400;
  return demoFlota.map(d => {
    const x = (d.ini + T * d.v) % d.ac.at(-1); let i = 1; while (d.ac[i] < x) i++;
    const k = (x - d.ac[i-1]) / ((d.ac[i] - d.ac[i-1]) || 1), a = d.t[i-1], b = d.t[i];
    const st = BASE.lineas[d.linea]['AB'.split('').filter(q => BASE.lineas[d.linea][q])[d.s]][1];
    return {id: '0-' + d.coche, coche: d.coche, linea: d.linea, empresa: null, emp: BASE.lineas[d.linea].e, sentido: 'AB'.split('').filter(q => BASE.lineas[d.linea][q])[d.s], ll: [a[0]+(b[0]-a[0])*k, a[1]+(b[1]-a[1])*k], edad: 8, dest: PARADA.get(st.at(-1))?.nom};
  });
}
const titulo = s => s.toLowerCase().replace(/(^|[\s.(-])([a-záéíóúñü])/g, (m, a, b) => a + b.toUpperCase()).replace(/ (De|Del|La|Las|Los|Y|E)(?= )/g, m => m.toLowerCase());
async function traerBuses() {
  if (DEMO) { buses = busesDemo(); ultima = Date.now(); Tiempos.actualizar(buses); refrescarTiempos(); return pintarBuses(); }
  try {
    const r = await fetch(CONFIG.buses, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: '{}', signal: AbortSignal.timeout?.(15000)});
    if (!r.ok) throw new Error(r.status);
    const d = await r.json();
    buses = (d.features || []).filter(f => f.geometry?.coordinates?.length > 1 && f.properties?.codigoBus && !(f.properties.frecuencia > 9e5)).map(f => {
      const p = f.properties, [o, a] = f.geometry.coordinates;
      return {id: `${+p.codigoEmpresa || 0}-${p.codigoBus}`, coche: +p.codigoBus, linea: String(p.linea ?? '').trim(), empresa: +p.codigoEmpresa || null, emp: EMPRESAS[p.codigoEmpresa] || '', variante: p.variante, ll: [a, o], edad: (p.frecuencia ?? 0) / 1000, dest: p.destinoDesc ? titulo(p.destinoDesc) : PARADA.get(BASE.destinos[p.variante])?.nom};
    });
    const unicos = new Map; for (const b of buses) if (!(unicos.get(b.id)?.edad <= b.edad)) unicos.set(b.id, b); buses = [...unicos.values()];
    ultima = Date.now(); falla = false; Tiempos.actualizar(buses);
  } catch { falla = true; }
  refrescarTiempos();
  pintarBuses();
}
const pasa = b => !filtro || (filtro.tipo === 'linea' ? b.linea === filtro.linea : true);
const marcas = new Map; let busSel = null;
function pintarBuses() {
  const v = mapa.getBounds().pad(.15), vis = buses.filter(b => pasa(b) && v.contains(b.ll)), puntos = vis.length > 140;
  const quedan = new Set;
  for (const b of vis) {
    const sel = b.id === busSel, k = b.id + (puntos && !sel ? 'p' : 'i'); quedan.add(k);
    let m = marcas.get(k);
    const firma = b.linea + sel + (b.edad > 180);
    if (m && m.firma !== firma) { gBus.removeLayer(m); m = null; }
    if (!m) {
      m = puntos && !sel ? L.circleMarker(b.ll, {renderer: lienzo, radius: 5, color: color('--tierra'), weight: 1.5, fillColor: color('--bus'), fillOpacity: 1})
        : L.marker(b.ll, {icon: icono('bus' + (sel ? ' sel' : '') + (b.edad > 180 ? ' viejo' : ''), esc(b.linea || '?')), title: `Línea ${b.linea}, coche ${b.coche}`, zIndexOffset: sel ? 900 : 0});
      m.on('click', () => verBus(b.id)); m.firma = firma; m.addTo(gBus); marcas.set(k, m);
    } else m.setLatLng(b.ll);
  }
  for (const [k, m] of marcas) if (!quedan.has(k)) { gBus.removeLayer(m); marcas.delete(k); }
  pintarEstado();
}
function pintarEstado() {
  const e = $('#estado'), s = Math.round((Date.now() - ultima) / 1000), n = buses.filter(pasa).length;
  const que = filtro?.tipo === 'linea' ? `línea ${filtro.linea}: ${n} ómnibus` : `${n} ómnibus`;
  e.className = falla ? 'mal' : ultima ? 'ok' : '';
  e.lastElementChild.textContent = DEMO ? `Ómnibus de ejemplo · ${que}`
    : falla ? (ultima ? `Sin conexión con los ómnibus · última posición hace ${s < 90 ? s + ' s' : Math.round(s/60) + ' min'}` : 'No pudimos traer los ómnibus. Reintentando…')
    : ultima ? `En vivo · ${que}` : 'Buscando ómnibus…';
}

/* ---------- diagnóstico: abrir el link con ?diag al final ---------- */
function diagnostico() {
  if (!location.search.includes('diag')) return;
  let e = $('#diag'); if (!e) { e = document.createElement('pre'); e.id = 'diag'; document.body.append(e); }
  e.textContent = Tiempos.diagnostico(buses);
}

/* ---------- avisos ---------- */
let avisos = [], oficiales = [], sinAvisos = false, sinDesvios = false;
async function api(ruta, cuerpo) {
  let r;
  try { r = await fetch(CONFIG.supabase + '/rest/v1/' + ruta, {method: cuerpo ? 'POST' : 'GET', headers: {apikey: CONFIG.clave, 'Content-Type': 'application/json'}, body: cuerpo && JSON.stringify(cuerpo)}); }
  catch { throw new Error('No hay conexión. Tu aviso no se envió; probá de nuevo.'); }
  const t = await r.text(); let j = null; try { j = t ? JSON.parse(t) : null; } catch {}
  if (!r.ok) throw new Error(j?.code === 'P0001' ? j.message : r.status === 404 ? 'Los avisos todavía no están habilitados.' : 'No se pudo guardar. Probá de nuevo en un momento.');
  return j;
}
/* Un desvío del Registro de Desvíos (tabla registro_desvios), listo para mostrar */
function delRegistro(d) {
  const [donde, ...mot] = d.titulo.split(' – '), obs = d.observaciones || '', geo = d.geo || {};
  const hora = (obs.match(/^\s*Hora:\s*(.*)$/mi) || [])[1]?.trim() || '';
  const hs = [...hora.matchAll(/\b([01]?\d|2[0-4]):([0-5]\d)\b/g)].map(m => m[0].padStart(5, '0'));
  const dia = (f, h) => new Date(`${f}T${h}:00-03:00`), fin = d.fecha_fin || null, rango = /\bdel\b/i.test(hora);
  let desde = dia(d.fecha_inicio, hs[0] && hs[0] < '24:00' ? hs[0] : '00:00'), hasta = null;
  if (fin) {
    const pasaMedianoche = !rango && hs[1] && hs[1] <= hs[0]; // ej. de 22:00 a 02:00
    hasta = hs[1] && hs[1] < '24:00' && !/largada/i.test(hora.split(hs[1])[0]) ? dia(fin, hs[1]) : dia(fin, '23:59');
    if (pasaMedianoche) hasta = new Date(+hasta + 864e5);
  }
  const lineas = [], texto = [];
  for (const l of d.lineas || []) (/^[A-Z0-9-]{1,5}$/i.test(l) ? lineas : texto).push(l);
  return {id: d.id, titulo: donde.trim(), motivo: mot.join(' – ').trim(), lineas, texto, hora, f1: d.fecha_inicio, f2: fin, desde, hasta,
    // lo que sigue a "Observaciones:" es interno; no se muestra
    detalle: obs.replace(/^\s*Hora:.*$/mi, '').split(/\bObservaciones:/i)[0].replace(/^\s*L[ií]neas?:[^\n]*$/gmi, '').trim(),
    paradas: (d.paradas_suspendidas || []).filter(p => !/^(no|-|ninguna)\.?$/i.test(p.trim())),
    zonas: (geo.zonas || []).map(z => z.coords).filter(c => c?.length),
    partes: (geo.recorridos || []).flatMap(x => x.tramos || []).filter(t => t?.length > 1),
    pPar: (geo.paradas || []).flatMap(x => (x.coords || []).map(ll => ({ll, t: x.texto})))};
}
const enMin = m => new Date(Date.now() + m * 6e4).toISOString();
if (DEMO) {
  avisos = [
    {id: 'e1', tipo: 'evento', lat: -34.9055, lng: -56.1866, lineas: null, confirma: 4, niega: 0, creado: enMin(-25)},
    {id: 'e2', tipo: 'siniestro', lat: -34.8945, lng: -56.1650, lineas: null, confirma: 0, niega: 0, creado: enMin(-6)},
    {id: 'e3', tipo: 'agua', lat: -34.8887, lng: -56.1829, lineas: null, confirma: 2, niega: 1, creado: enMin(-70)}];
  for (const a of avisos) { // engancho el ejemplo a la calle con recorridos más cercana
    let m = 1e9, q; for (const p of PARADA.values()) { const d = metros(p.ll, [a.lat, a.lng]); if (d < m && p.lineas.size > 3) { m = d; q = p; } }
    [a.lat, a.lng] = q.ll; a.lineas = lineasEn(q.ll).slice(0, 14);
  }
  oficiales = (CONFIG.registroEjemplo || []).map(delRegistro);
}
async function traerAvisos() {
  if (!DEMO) {
    const ayer = new Date(Date.now() - 27 * 36e5).toISOString().slice(0, 10);
    const [a, o] = await Promise.allSettled([api('rpc/pub_avisos_vigentes', {}),
      api(`registro_desvios?select=id,titulo,lineas,fecha_inicio,fecha_fin,paradas_suspendidas,observaciones,geo&or=(fecha_fin.is.null,fecha_fin.gte.${ayer})&order=fecha_inicio`)]);
    sinAvisos = a.status === 'rejected';
    if (a.value) avisos = a.value.map(x => ({...x, lineas: x.lineas.filter(l => BASE.lineas[l])}));
    sinDesvios = o.status === 'rejected'; if (o.value) oficiales = o.value.map(delRegistro);
  }
  pintarAvisos();
}
const vigente = o => o.desde <= new Date() && !(o.hasta < new Date());
const puntosDe = o => [...o.zonas, ...o.partes].flat().concat(o.pPar.map(p => p.ll));
function trazarDesvio(o, g) {
  if (o.partes.length) L.polyline(o.partes, {renderer: lienzo, color: color('--desvio'), weight: 5, dashArray: '1 9', interactive: false}).addTo(g);
  if (o.zonas.length) L.polyline(o.zonas, {renderer: lienzo, color: color('--rojo'), weight: 8, interactive: false}).addTo(g);
  for (const p of o.pPar) L.circleMarker(p.ll, {renderer: lienzo, radius: 6, color: color('--rojo'), weight: 3, fillColor: '#fff', fillOpacity: 1}).bindTooltip(esc('Parada suspendida: ' + p.t)).addTo(g);
  const z = o.zonas[0] || o.partes[0] || o.pPar.map(p => p.ll); if (z.length) L.marker(z[z.length >> 1], {icon: icono('seña ofi', IC.calle), title: 'Desvío: ' + o.titulo}).on('click', () => hojaAvisos('of' + o.id)).addTo(g);
}
function pintarAvisos() {
  gAvi.clearLayers();
  oficiales.filter(vigente).forEach(o => trazarDesvio(o, gAvi));
  for (const a of avisos) L.marker([a.lat, a.lng], {icon: icono('seña', IC.ojo), title: CALLE[a.tipo], zIndexOffset: 500}).on('click', () => hojaAvisos(a.id)).addTo(gAvi);
  const n = avisos.length + oficiales.filter(vigente).length;
  $('#n-avisos span').textContent = n ? `Avisos (${n})` : 'Avisos';
}

/* ---------- hojas ---------- */
const hoja = $('#hoja'); let vista = null;
function abrir(nombre, titulo, sub, cuerpo, baja) {
  $('#pedir').hidden = true;
  vista = nombre; hoja.className = baja ? 'baja' : ''; hoja.hidden = false; $('#pin').hidden = nombre !== 'donde'; $('#sugerencias').hidden = true;
  hoja.innerHTML = `<div class="cab"><div><h2>${titulo}</h2>${sub ? `<p>${sub}</p>` : ''}</div><button class="x" data-x>Cerrar</button></div>${cuerpo}`;
  hoja.scrollTop = 0; hoja.focus({preventScroll: true});
  for (const [id, on] of [['#n-avisos', nombre === 'avisos'], ['#n-mapa', nombre !== 'avisos']]) on ? $(id).setAttribute('aria-current', 'page') : $(id).removeAttribute('aria-current');
}
function cerrar() { vista = null; hoja.hidden = true; $('#pin').hidden = true; busSel = null; $('#n-mapa').setAttribute('aria-current', 'page'); $('#n-avisos').removeAttribute('aria-current'); pintarBuses(); }
const chipsLineas = ls => `<div class="chips">${ls.slice(0, 24).map(l => `<span class="tag">${esc(l)}</span>`).join('')}${ls.length > 24 ? `<span class="tag">y ${ls.length - 24} más</span>` : ''}</div>`;

function verBus(id) { // id = empresa-coche: el número de coche se repite entre empresas
  const b = buses.find(x => x.id === id); if (!b) return;
  busSel = id;
  abrir('bus', `Línea ${esc(b.linea)}`, `Coche ${b.coche}${b.emp ? ' · ' + esc(b.emp) : ''}${b.dest ? `<br>Hacia ${esc(b.dest)}` : ''}`,
    `<p class="nota">${esc(lugar(b.ll))}${b.edad > 180 ? ` · posición de hace ${Math.round(b.edad/60)} min` : ''}</p>
     <h3>Próximas paradas</h3><div id="tiempos"></div>
     <button class="ir" data-problema="${b.id}">Avisar un problema en este coche</button>
     ${BASE.lineas[b.linea] ? `<button class="seg" data-linea="${esc(b.linea)}">Ver toda la línea ${esc(b.linea)}</button>` : ''}`, true);
  mapa.panTo([b.ll[0] - (hoja.offsetHeight / 2) * metrosPx() / 111000, b.ll[1]]); pintarBuses(); masParadas = false; refrescarTiempos();
}
const metrosPx = () => 156543 * Math.cos(34.9 * Math.PI / 180) / 2 ** mapa.getZoom();
function verParada(id) {
  const p = PARADA.get(id), ls = [...p.lineas].sort(orden);
  abrir('parada', esc(p.nom), `Parada ${p.id}`, `<h3>Próximos ómnibus</h3><div id="tiempos"></div><h3>Líneas que pasan</h3><div class="chips">${ls.map(l => `<button class="chip" data-linea="${esc(l)}">${esc(l)}</button>`).join('') || '<p class="nota">Sin líneas urbanas en el recorrido principal.</p>'}</div>`, true);
  paradaSel = id; refrescarTiempos();
}
/* ---------- tiempos de llegada: se actualizan solos mientras la hoja está abierta ---------- */
let paradaSel = null, masParadas = false;
const NOTA = '<p class="nota">Tiempos aproximados, según cómo viene circulando el tránsito.</p>';
function refrescarTiempos() {
  diagnostico();
  const c = document.getElementById('tiempos'); if (!c) return; let h = '';
  const min = (s, salir) => salir ? '<b>Sin salir</b>' : `<b${s < 75 ? ' class="ya"' : ''}>${textoMin(s)}</b>`;
  if (vista === 'parada') {
    const cuenta = {}, l = Tiempos.enParada(paradaSel, buses).filter(x => (cuenta[x.b.linea] = (cuenta[x.b.linea] || 0) + 1) <= 2).slice(0, 12);
    h = l.map(x => `<button class="llega" data-coche="${x.b.id}"><span class="chapa">${esc(x.b.linea)}</span><span>${x.b.dest ? 'Hacia ' + esc(x.b.dest) : 'Coche ' + x.b.coche}<small>${dist(x.m)}</small></span>${min(x.seg, x.porSalir)}</button>`).join('') + (l.length ? NOTA : `<p class="nota">${falla ? 'Ahora no podemos ver los ómnibus.' : 'No vemos ningún ómnibus en camino a esta parada.'}</p>`);
  } else if (vista === 'bus') {
    const b = buses.find(x => x.id === busSel), r = b && Tiempos.delCoche(b);
    if (!r) h = `<p class="nota">${b ? 'Todavía no sabemos hacia dónde va este coche. Esperá unos segundos; si está desviando, no podemos calcularlo.' : 'Este coche dejó de transmitir.'}</p>`;
    else if (!r.paradas.length) h = '<p class="nota">Está terminando el recorrido.</p>';
    else h = (r.porSalir ? '<p class="nota">Todavía no salió. Los tiempos cuentan desde que arranque.</p>' : '') + r.paradas.slice(0, masParadas ? 200 : 4).map(p => `<button class="llega" data-parada="${p.id}"><span hidden></span><span>${esc(PARADA.get(p.id).nom)}</span>${min(p.seg)}</button>`).join('')
      + (!masParadas && r.paradas.length > 4 ? `<button class="seg" data-mas>Ver las ${r.paradas.length} paradas que le quedan</button>` : '') + NOTA;
  }
  if (c.innerHTML !== h) c.innerHTML = h;
}
function variantesListas() {
  for (const p of VARIANTES.extra) if (!PARADA.has(p[0])) PARADA.set(p[0], {id: p[0], nom: p[1], ll: [p[2]/1e5, p[3]/1e5], lineas: new Set});
  for (const k in VARIANTES.v) for (const id of VARIANTES.v[k][2]) PARADA.get(id)?.lineas.add(VARIANTES.v[k][0]);
  window.VARIANTES_OK = true; Tiempos.olvidar(); Tiempos.actualizar(buses); pintarFijos(); refrescarTiempos();
}
function verLinea(l) {
  filtro = {tipo: 'linea', linea: l}; $('#q').value = 'Línea ' + l; $('#limpiar').hidden = false; $('#sugerencias').hidden = true; $('#q').blur(); cerrar();
  gRec.clearLayers(); const t = traza(l);
  if (t.length) { L.polyline(t, {renderer: lienzo, color: color('--bus'), weight: 5, opacity: .55, interactive: false}).addTo(gRec); mapa.fitBounds(L.latLngBounds(t.flat()), {paddingTopLeft: [24, 120], paddingBottomRight: [24, 24]}); }
  pintarFijos(); pintarBuses();
}
function quitarFiltro() { filtro = null; gRec.clearLayers(); $('#q').value = ''; $('#limpiar').hidden = true; $('#sugerencias').hidden = true; pintarFijos(); pintarBuses(); }

function hojaAvisos(id) {
  const votados = leer('votos', []), f = x => x.split('-').reverse().slice(0, 2).map(Number).join('/');
  const cuando = o => (!o.f2 ? `Desde el ${f(o.f1)}` : o.f1 === o.f2 ? `El ${f(o.f1)}` : `Del ${f(o.f1)} al ${f(o.f2)}`) + (o.hora ? ' · ' + (/^\d/.test(o.hora) ? 'Hora ' : '') + esc(o.hora) : '');
  const of = o => `<div class="aviso" id="a-of${esc(o.id)}"><b>${esc(o.titulo)}</b>${o.motivo ? `<p>${esc(o.motivo)}</p>` : ''}<p class="nota">${cuando(o)}</p>${o.lineas.length ? chipsLineas(o.lineas) : ''}${o.texto.length ? `<p>${esc(o.texto.join(', '))}</p>` : ''}
    ${o.detalle || o.paradas.length ? `<details><summary>Recorrido y paradas</summary>${o.detalle ? `<p class="pre">${esc(o.detalle)}</p>` : ''}${o.paradas.length ? `<p><b class="chica">Paradas suspendidas</b></p><ul>${o.paradas.map(p => `<li>${esc(p)}</li>`).join('')}</ul>` : ''}</details>` : ''}
    ${puntosDe(o).length ? `<div class="acc"><button data-ver="of${esc(o.id)}">Ver en el mapa</button></div>` : ''}</div>`;
  const gente = avisos.map(a => `<div class="aviso" id="a-${esc(a.id)}"><b>${CALLE[a.tipo]}</b><p>${esc(lugar([a.lat, a.lng]))}</p>
    <p class="nota">${hace(a.creado)} · ${a.confirma ? `${a.confirma === 1 ? 'una persona más lo confirmó' : a.confirma + ' personas más lo confirmaron'}` : 'sin confirmar'}</p>${a.lineas.length ? chipsLineas(a.lineas) : ''}
    <div class="acc"><button data-ver="${esc(a.id)}">Ver en el mapa</button>${votados.includes(a.id) ? '<span class="nota">Gracias por tu respuesta</span>' : `<button data-voto="1" data-id="${esc(a.id)}">Sigue ahí</button><button data-voto="0" data-id="${esc(a.id)}">Ya no está</button>`}</div></div>`).join('');
  const hoy = oficiales.filter(vigente), prox = oficiales.filter(o => o.desde > new Date());
  abrir('avisos', 'Avisos en la calle', '', `<h3>De quienes viajan${DEMO ? " (ejemplos)" : ""}</h3>${gente || `<p class="nota">${sinAvisos ? 'No pudimos traer los avisos.' : 'No hay avisos ahora. Si ves algo, tocá Avisar.'}</p>`}
    <h3>Desvíos informados</h3>${hoy.map(of).join('') || `<p class="nota">${sinDesvios ? 'No pudimos traer los desvíos.' : 'No hay desvíos informados en este momento.'}</p>`}${prox.length ? `<h3>Próximos</h3>${prox.map(of).join('')}` : ''}`);
  if (id) document.getElementById('a-' + id)?.scrollIntoView({block: 'start'});
}

/* ---------- avisar ---------- */
let av = {};
function hojaAvisar() {
  av = {};
  abrir('avisar', '¿Qué viste?', '', `<div class="dos"><button class="op grande" data-que="calle">${IC.calle}En la calle<small>Corte, desvío, obra</small></button><button class="op grande" data-que="bus">${IC.bus}En el ómnibus<small>Suciedad, mal estado</small></button></div>`);
}
function hojaDonde() {
  const c = yo || mapa.getCenter();
  abrir('donde', 'Marcá dónde es', 'Mové el mapa hasta que el pin quede en el lugar.', `<p id="lugar"></p><button class="ir" data-lugar>Es acá</button>`, true);
  $('#pin').style.top = altoPin() + 'px'; mapa.setZoom(16, {animate: false}); mapa.setView(c, 16, {animate: false});
  if (yo) mapa.panBy([0, mapa.getSize().y / 2 - altoPin()], {animate: false}); moverPin();
}
const altoPin = () => (innerHeight - hoja.offsetHeight - 64 + 110) / 2;
const puntoPin = () => { const p = mapa.containerPointToLatLng([mapa.getSize().x / 2, altoPin()]); return [p.lat, p.lng]; };
function moverPin() { if (vista === 'donde') { const t = $('#lugar'); if (t) t.textContent = lugar(puntoPin()); } }
function hojaCalle() {
  const ls = lineasEn(av.ll); av.lineas = new Set(ls);
  abrir('calle', '¿Qué está pasando?', esc(lugar(av.ll)), `<div class="dos">${Object.entries(CALLE).map(([k, t]) => `<button class="op" data-tipo="${k}" aria-pressed="false">${t}</button>`).join('')}</div>
    <p class="nota" id="n911" hidden>Si hay personas heridas, llamá primero al 911.</p>
    ${ls.length ? `<h3>Líneas que pasan por ahí</h3><p class="nota" style="margin:0 0 8px">Sacá las que no estén afectadas.</p><div class="chips">${ls.map(l => `<button class="chip" data-afecta="${esc(l)}" aria-pressed="true">${esc(l)}</button>`).join('')}</div>` : ''}
    ${campoDetalle('Algo más (opcional)')}<button class="ir" data-enviar="calle" disabled>Enviar aviso</button><p class="error" hidden></p>`);
}
const campoDetalle = t => `<label for="detalle">${t}</label><textarea class="campo" id="detalle" maxlength="280"></textarea><p class="nota">No se publica. No pongas nombres, teléfonos ni matrículas.</p>
  <h3>Foto (opcional)</h3><p class="leyenda"><b>Sin caras.</b> Sacá la foto solo del problema, sin personas ni matrículas. La revisamos en tu teléfono: si se ve una cara, no se puede subir. La ve solo el equipo que atiende los avisos.</p>
  <div id="foto"><label class="seg boton" for="archivo">Agregar foto</label></div><input type="file" id="archivo" accept="image/*"><p class="error" id="efoto" role="alert" hidden></p>`;

/* ---------- fotos: se achican, pierden la ubicación y se revisan antes de salir del teléfono ---------- */
let detector = null, turno = 0;
const cargarDetector = () => detector ??= (async () => {
  if (!window.faceapi) await new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'face-api.js'; s.onload = ok; s.onerror = no; document.head.append(s); });
  const r = await fetch('modelo.json'); if (!r.ok) throw new Error(r.status);
  const m = await r.json(), pesos = Uint8Array.from(atob(m.pesos), x => x.charCodeAt(0));
  faceapi.nets.tinyFaceDetector.loadFromWeightMap(faceapi.tf.io.decodeWeights(pesos.buffer, m.manifiesto.flatMap(g => g.weights)));
})().catch(e => { detector = null; throw e; });
function recorte(im, x, y, w, h, lado) {
  const k = Math.min(1, lado / Math.max(w, h)), c = document.createElement('canvas'); c.width = Math.round(w * k); c.height = Math.round(h * k);
  c.getContext('2d').drawImage(im, x, y, w, h, 0, 0, c.width, c.height); return c;
}
async function hayCara(c) {
  await cargarDetector(); const w = c.width, h = c.height, p = .58; // foto entera y cuatro cuartos superpuestos, para las caras chicas
  const vistas = [[0, 0, w, h], ...[[0, 0], [1-p, 0], [0, 1-p], [1-p, 1-p]].map(([x, y]) => [x*w, y*h, p*w, p*h])];
  for (const [i, v] of vistas.entries()) if ((await faceapi.detectAllFaces(recorte(c, ...v, 1280), new faceapi.TinyFaceDetectorOptions({inputSize: 608, scoreThreshold: i ? .5 : .4}))).length) return true;
  return false;
}
async function elegirFoto(f) {
  const t = ++turno, caja = $('#foto'), er = $('#efoto'), vale = () => t === turno && caja.isConnected;
  av.foto = null; er.hidden = true; av.revisando = true; listo(); caja.innerHTML = '<p class="nota">Revisando que no se vean caras…</p>';
  let mal = '', c;
  try {
    const url = URL.createObjectURL(f), im = new Image(); im.src = url;
    try { await im.decode(); } catch { mal = 'No pudimos abrir esa imagen. Probá con otra foto.'; }
    if (!mal) { c = recorte(im, 0, 0, im.naturalWidth, im.naturalHeight, 1280); if (await hayCara(c)) mal = 'Se ve una cara, así que esta foto no se puede subir. Sacá otra enfocando solo el problema.'; }
    URL.revokeObjectURL(url);
  } catch { mal = 'No pudimos revisar la foto, así que no se puede subir. Podés mandar el aviso sin foto.'; }
  if (!vale()) return;
  av.revisando = false;
  if (!mal) { av.foto = await new Promise(r => c.toBlob(r, 'image/jpeg', .8)); if (!vale()) return; }
  if (av.foto) { c.className = 'mini'; caja.innerHTML = '<div class="acc"><button type="button" data-sinfoto>Quitar foto</button></div>'; caja.prepend(c); }
  else { caja.innerHTML = '<label class="seg boton" for="archivo">Elegir otra foto</label>'; er.textContent = mal || 'No pudimos preparar la foto. Probá con otra.'; er.hidden = false; }
  listo();
}
const listo = () => { const b = hoja.querySelector('[data-enviar]'); if (b) b.disabled = av.revisando || !(av.tipo || av.prob?.size); };
async function subirFoto(id) {
  const r = await fetch(`${CONFIG.supabase}/storage/v1/object/pub-fotos/${id}.jpg`, {method: 'POST', headers: {apikey: CONFIG.clave, 'Content-Type': 'image/jpeg'}, body: av.foto}).catch(() => null);
  return !!r?.ok;
}
function hojaElegirBus() {
  const c = yo || [mapa.getCenter().lat, mapa.getCenter().lng];
  const cerca = buses.map(b => [metros(b.ll, c), b]).sort((a, b) => a[0] - b[0]).slice(0, 6);
  abrir('elegir', '¿En qué coche?', yo ? 'Los más cercanos a vos ahora' : 'Los más cercanos al centro del mapa', `${cerca.map(([d, b]) => `<button class="fila" style="padding-inline:0" data-problema="${b.id}"><span class="chapa" style="flex:none">${esc(b.linea)}</span><span>Coche ${b.coche}<small>${b.dest ? 'Hacia ' + esc(b.dest) + ' · ' : ''}${dist(d)}</small></span></button>`).join('') || '<p class="nota">No hay ómnibus en el mapa ahora.</p>'}
    <form id="fcoche"><label for="coche">O escribí el número de coche</label><input class="campo" id="coche" inputmode="numeric" maxlength="5" placeholder="Está adentro y afuera del ómnibus"><label for="empresa">Empresa</label><select class="campo" id="empresa"><option value="">No sé</option>${Object.entries(EMPRESAS).map(([k, t]) => `<option value="${k}">${t}</option>`).join('')}</select><button class="seg">Seguir</button><p class="error" hidden></p></form>`);
}
function hojaProblema(id) {
  const b = buses.find(x => x.id === id), [e, coche] = id.split('-').map(Number); av = {coche, linea: b?.linea || null, empresa: b?.empresa || e || null, ll: b?.ll || null, prob: new Set};
  abrir('problema', '¿Qué tiene?', `Coche ${coche}${EMPRESAS[av.empresa] ? ' · ' + EMPRESAS[av.empresa] : ''}${b ? ` · Línea ${esc(b.linea)}` : ''}`, `<div class="dos">${Object.entries(BUS).map(([k, t]) => `<button class="op" data-prob="${k}" aria-pressed="false">${t}</button>`).join('')}</div>
    ${campoDetalle('Contanos un poco más (opcional)')}<button class="ir" data-enviar="bus" disabled>Enviar aviso</button><p class="error" hidden></p>`);
}
async function enviar(que, bt) {
  const det = $('#detalle').value.trim(), er = hoja.querySelector('.error:last-of-type:not(#efoto)'); er.hidden = true; bt.disabled = true; let sinFoto = ''; bt.textContent = 'Enviando…';
  try {
    if (que === 'calle') {
      const f = {p_disp: disp, p_tipo: av.tipo, p_lat: +av.ll[0].toFixed(5), p_lng: +av.ll[1].toFixed(5), p_lugar: lugar(av.ll).slice(0, 120), p_lineas: [...av.lineas], p_detalle: det, p_foto: !!av.foto};
      let id = 'm' + Date.now(); if (!DEMO) { id = await api('rpc/pub_avisar_calle', f); if (av.foto && !await subirFoto(id)) sinFoto = ' La foto no se pudo subir.'; }
      avisos.unshift({id, tipo: av.tipo, lat: f.p_lat, lng: f.p_lng, lineas: f.p_lineas, confirma: 0, niega: 0, creado: new Date().toISOString()});
      guardar('votos', [...leer('votos', []), id].slice(-300)); pintarAvisos(); cerrar(); toast(DEMO ? 'Aviso agregado al mapa de ejemplo.' : 'Aviso publicado. ¡Gracias!' + sinFoto);
    } else {
      if (!DEMO) { const id = await api('rpc/pub_reportar_bus', {p_disp: disp, p_coche: av.coche, p_linea: av.linea, p_empresa: av.empresa, p_problemas: [...av.prob], p_detalle: det, p_lat: av.ll?.[0] ?? null, p_lng: av.ll?.[1] ?? null, p_foto: !!av.foto}); if (av.foto && !await subirFoto(id)) sinFoto = ' La foto no se pudo subir.'; }
      cerrar(); toast(DEMO ? 'Así quedaría enviado. En el ejemplo no se guarda.' : 'Recibido. Gracias por avisar.' + sinFoto);
    }
  } catch (e) { er.textContent = e.message; er.hidden = false; bt.disabled = false; bt.textContent = 'Enviar aviso'; er.scrollIntoView({block: 'nearest'}); }
}
let tt; function toast(t) { const e = $('#toast'); e.textContent = t; e.classList.add('si'); clearTimeout(tt); tt = setTimeout(() => e.classList.remove('si'), 4000); }

function ubicar(cb) {
  const no = () => { cb ? cb() : toast('No pudimos ver tu ubicación. Mové el mapa a mano.'); };
  if (!navigator.geolocation) return no();
  navigator.geolocation.getCurrentPosition(p => {
    const ll = [p.coords.latitude, p.coords.longitude];
    if (metros(ll, [-34.85, -56.17]) > 45000) return cb ? cb() : toast('Estás fuera de la zona del mapa.');
    yo = ll; gYo.clearLayers(); L.circleMarker(yo, {radius: 8, color: '#fff', weight: 3, fillColor: '#1a73e8', fillOpacity: 1, interactive: false}).addTo(gYo);
    cb ? cb() : mapa.setView(yo, 16);
  }, no, {enableHighAccuracy: true, timeout: 6000, maximumAge: 30000});
}

/* ---------- eventos ---------- */
hoja.addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
  if ('x' in d) cerrar();
  else if (d.que === 'calle') { b.disabled = true; yo ? hojaDonde() : ubicar(() => vista === 'avisar' && hojaDonde()); }
  else if (d.que === 'bus') { b.disabled = true; yo ? hojaElegirBus() : ubicar(() => vista === 'avisar' && hojaElegirBus()); }
  else if ('lugar' in d) { av.ll = puntoPin(); hojaCalle(); }
  else if (d.tipo) { av.tipo = d.tipo; hoja.querySelectorAll('[data-tipo]').forEach(x => x.setAttribute('aria-pressed', x === b)); $('#n911').hidden = d.tipo !== 'siniestro'; listo(); }
  else if (d.afecta) { const on = !av.lineas.delete(d.afecta); if (on) av.lineas.add(d.afecta); b.setAttribute('aria-pressed', on); }
  else if (d.prob) { const on = !av.prob.delete(d.prob); if (on) av.prob.add(d.prob); b.setAttribute('aria-pressed', on); listo(); }
  else if ('sinfoto' in d) { av.foto = null; turno++; $('#archivo').value = ''; $('#foto').innerHTML = '<label class="seg boton" for="archivo">Agregar foto</label>'; }
  else if (d.enviar) enviar(d.enviar, b);
  else if ('mas' in d) { masParadas = true; refrescarTiempos(); }
  else if (d.coche) { const b = buses.find(x => x.id === d.coche); if (b) { mapa.setView(b.ll, 16, {animate: false}); verBus(b.id); } }
  else if (d.parada) { mapa.setView(PARADA.get(+d.parada).ll, 17, {animate: false}); verParada(+d.parada); }
  else if (d.problema) hojaProblema(d.problema);
  else if (d.linea) verLinea(d.linea);
  else if (d.ver) { const a = avisos.find(x => x.id === d.ver), o = oficiales.find(x => 'of' + x.id === d.ver); cerrar();
    if (a) mapa.setView([a.lat, a.lng], 16);
    else { if (!vigente(o)) { quitarFiltro(); trazarDesvio(o, gRec); } mapa.fitBounds(L.latLngBounds(puntosDe(o)), {paddingTopLeft: [40, 130], paddingBottomRight: [40, 50], maxZoom: 16}); }  }
  else if (d.voto) {
    const a = avisos.find(x => x.id === d.id), si = d.voto === '1'; b.disabled = true;
    try { if (!DEMO) await api('rpc/pub_votar', {p_disp: disp, p_aviso: d.id, p_sigue: si}); si ? a.confirma++ : a.niega++; guardar('votos', [...leer('votos', []), d.id].slice(-300)); hojaAvisos(d.id); }
    catch (er) { toast(er.message); b.disabled = false; }
  }
});
hoja.addEventListener('change', e => { if (e.target.id === 'archivo' && e.target.files[0]) { elegirFoto(e.target.files[0]); e.target.value = ''; } });
hoja.addEventListener('submit', e => {
  e.preventDefault(); const n = +$('#coche').value.trim(), er = hoja.querySelector('.error');
  if (!Number.isInteger(n) || n < 1) { er.textContent = 'Escribí el número de coche, solo con cifras.'; er.hidden = false; return; }
  const emp = $('#empresa').value, mismos = buses.filter(b => b.coche === n && (!emp || b.empresa === +emp));
  if (!emp && mismos.length > 1) { er.textContent = `Hay más de un coche ${n}: ${mismos.map(b => b.emp).join(' y ')}. Elegí la empresa.`; er.hidden = false; return; }
  hojaProblema(mismos.length ? mismos[0].id : `${emp || 0}-${n}`);
});
$('#n-mapa').onclick = cerrar; $('#n-avisos').onclick = () => hojaAvisos(); $('#n-avisar').onclick = hojaAvisar; $('#ubicar').onclick = () => ubicar();
$('#limpiar').onclick = quitarFiltro;
const plano = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
let resultados = [];
$('#q').oninput = () => {
  const t = plano($('#q').value.trim()).replace(/^linea\s+/, ''), c = $('#sugerencias'); $('#limpiar').hidden = !t; if (!t) return quitarFiltro();
  const ls = TODAS.filter(l => plano(l).startsWith(t)).slice(0, 6).map(l => ({l, h: `<span class="chapa" style="flex:none">${esc(l)}</span><span>${esc(BASE.lineas[l].n)}<small>${esc(BASE.lineas[l].e)}</small></span>`}));
  const cs = /^\d{2,}$/.test(t) ? buses.filter(b => String(b.coche).startsWith(t)).slice(0, 3).map(b => ({c: b.id, h: `<span class="chapa gris" style="flex:none">${b.coche}</span><span>Coche en la línea ${esc(b.linea)}<small>${esc(b.emp)}</small></span>`})) : [];
  const pal = t.split(/\s+/), ps = t.length > 2 ? [...PARADA.values()].filter(p => String(p.id) === t || pal.every(w => plano(p.nom).includes(w))).slice(0, 6).map(p => ({p: p.id, h: `<span>${esc(p.nom)}<small>Parada ${p.id}</small></span>`})) : [];
  resultados = [...ls, ...cs, ...ps];
  c.innerHTML = resultados.map((r, i) => `<button class="fila" type="button" data-i="${i}">${r.h}</button>`).join('') || '<p style="margin:0;padding:16px">No encontramos nada con ese nombre.</p>'; c.hidden = false;
};
function elegir(r) {
  if (!r) return; if (r.l) return verLinea(r.l); $('#sugerencias').hidden = true; $('#q').blur();
  if (r.c) { const b = buses.find(x => x.id === r.c); if (b) { mapa.setView(b.ll, 16, {animate: false}); verBus(r.c); } }
  else { mapa.setView(PARADA.get(r.p).ll, 17, {animate: false}); verParada(r.p); }
}
$('#sugerencias').onclick = e => elegir(resultados[e.target.closest('[data-i]')?.dataset.i]);
$('#buscar').onsubmit = e => { e.preventDefault(); elegir(resultados[0]); };
addEventListener('keydown', e => { if (e.key === 'Escape') { $('#sugerencias').hidden = true; if (vista) cerrar(); } });
mapa.on('moveend', () => { pintarFijos(); pintarBuses(); moverPin(); }).on('move', () => vista === 'donde' && moverPin()).on('zoomend', () => capaRed?.setStyle({weight: anchoCalle()}));
const tema = () => { pintarRed(); marcas.forEach(m => gBus.removeLayer(m)); marcas.clear(); pintarFijos(); pintarBuses(); pintarAvisos(); if (filtro?.tipo === 'linea') gRec.eachLayer(l => l.setStyle?.({color: color('--bus')})); };
matchMedia('(prefers-color-scheme:dark)').addEventListener('change', tema);
new MutationObserver(tema).observe(document.documentElement, {attributes: true, attributeFilter: ['data-theme']});

/* ---------- ubicación al abrir: pregunta una sola vez y recuerda la respuesta ---------- */
let movio = false; mapa.on('dragstart zoomstart', () => movio = true);
const centrarme = () => ubicar(() => { if (yo && !vista && !filtro && !movio) mapa.setView(yo, 16); });
$('#ubi-si').onclick = () => {
  $('#pedir').hidden = true;
  if (DEMO) return toast('En la demo no se puede usar la ubicación. En la app real, el mapa se centra donde estás.');
  guardar('ubi', 'si'); movio = false; ubicar();
};
$('#ubi-no').onclick = () => { $('#pedir').hidden = true; if (!DEMO) guardar('ubi', 'no'); };
(async () => {
  const antes = DEMO ? null : leer('ubi', null);
  if (antes === 'no') return;
  let permiso = ''; try { permiso = (await navigator.permissions.query({name: 'geolocation'})).state; } catch {}
  if (!DEMO && (antes === 'si' || permiso === 'granted')) return permiso === 'denied' ? null : centrarme();
  if (DEMO || (navigator.geolocation && permiso !== 'denied')) $('#pedir').hidden = !!(vista || filtro);
})();

/* ---------- arranque: solo consulta con la app a la vista ---------- */
pintarRed(); pintarFijos(); addEventListener('DOMContentLoaded', () => {
  traerBuses(); traerAvisos();
  const s = document.createElement('script'); s.src = 'variantes.js'; s.onload = variantesListas; document.head.append(s); // pesa más: se baja aparte
});
setInterval(() => document.hidden || traerBuses(), DEMO ? 2000 : CONFIG.cadaSeg * 1000);
setInterval(() => document.hidden || DEMO || traerAvisos(), 60000);
const reponer = () => { mapa.invalidateSize({animate: false}); tema(); }; // al volver a la app, redibuja todo
new ResizeObserver(() => mapa.invalidateSize({animate: false})).observe($('#mapa'));
addEventListener('pageshow', e => e.persisted && reponer());
document.addEventListener('visibilitychange', () => { if (!document.hidden) { reponer(); traerBuses(); DEMO || traerAvisos(); } });
if ('serviceWorker' in navigator && !DEMO && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
