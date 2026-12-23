'use strict';
/* Tiempos de llegada estimados.
   Ubica cada coche sobre su recorrido y divide lo que falta por la velocidad real
   observada en los últimos minutos (de la línea y, si hay pocos datos, de toda la red).
   Es una estimación propia: no es el dato oficial de Cómo Ir. */
const Tiempos = (() => {
  const VEL = 16 / 3.6, caminos = new Map(), hist = new Map(), porLinea = new Map();
  let red = {d: VEL * 8000, t: 8000};

  function armar(ids, factor) {
    const p = [], s = [], id = []; let ac = 0;
    for (const i of ids) { const q = PARADA.get(i); if (!q) continue; if (p.length) ac += metros(p.at(-1), q.ll) * factor; p.push(q.ll); s.push(ac); id.push(i); }
    return p.length > 1 ? {p, s, id, largo: ac} : null;
  }
  function camino(clave) {
    if (!caminos.has(clave)) {
      const v = window.VARIANTES_OK && VARIANTES.v[clave];
      const [l, s] = String(clave).split('|');
      caminos.set(clave, v ? armar(v[2], v[1]) : s && BASE.lineas[l]?.[s] ? armar(BASE.lineas[l][s][1], 1.08) : null);
    }
    return caminos.get(clave);
  }
  // el recorrido exacto si se conoce; si no, ida y vuelta de la línea, y se decide por hacia dónde avanza
  function candidatos(b) {
    if (window.VARIANTES_OK && VARIANTES.v[b.variante]?.[0] === b.linea) return [String(b.variante)];
    return ['A', 'B'].filter(s => BASE.lineas[b.linea]?.[s] && (!b.sentido || b.sentido === s)).map(s => b.linea + '|' + s);
  }
  function ubicarEn(c, ll, previo, dt) {
    let mejor = null, min = 300; const ops = [];
    for (let i = 1; i < c.p.length; i++) {
      const ax = (c.p[i-1][1]-ll[1])*91100, ay = (c.p[i-1][0]-ll[0])*111000, dx = (c.p[i][1]-ll[1])*91100-ax, dy = (c.p[i][0]-ll[0])*111000-ay;
      const k = Math.max(0, Math.min(1, -(ax*dx+ay*dy)/((dx*dx+dy*dy)||1))), d = Math.hypot(ax+k*dx, ay+k*dy), s = c.s[i-1] + k*(c.s[i]-c.s[i-1]);
      if (d < 300) ops.push([d, s]); if (d < min) { min = d; mejor = s; }
    }
    // si el recorrido pasa dos veces por el mismo lugar, vale el tramo que sigue a donde venía
    if (previo != null) { const q = ops.filter(o => o[0] < min + 60 && o[1] > previo - 150 && o[1] < previo + dt*20 + 300).sort((a, b) => a[0] - b[0])[0]; if (q) return q[1]; }
    return mejor;
  }
  function actualizar(buses) {
    const ahora = Date.now() / 1000, vistos = new Set;
    red.d *= .9; red.t *= .9; red.d += VEL * 60; red.t += 60;
    porLinea.forEach(x => { x.d *= .97; x.t *= .97; });
    for (const b of buses) {
      vistos.add(b.id);
      const t = ahora - b.edad, h = hist.get(b.id), cs = candidatos(b), firma = b.linea + cs.join();
      if (h && h.firma === firma && t - h.t < 4) continue; // es la misma señal de antes
      const mismo = h && h.firma === firma && t - h.t < 300, n = {firma, t, s: {}, av: {}, quieto: 0};
      for (const k of cs) {
        const c = camino(k); if (!c) continue;
        const s = ubicarEn(c, b.ll, mismo ? h.s[k] : null, mismo ? t - h.t : 0); if (s == null) continue;
        n.s[k] = s; n.av[k] = (mismo ? h.av[k] || 0 : 0) + (mismo && h.s[k] != null ? s - h.s[k] : 0);
      }
      const k = elegido(n, cs);
      if (mismo && k && h.s[k] != null) {
        const ds = n.s[k] - h.s[k], dt = t - h.t, c = camino(k);
        n.quieto = Math.abs(ds) < 25 ? h.quieto + dt : 0;
        if (ds > -30 && ds < dt * 22 && h.s[k] > 200 && n.s[k] < c.largo - 200 && n.quieto < 240) {
          const L = porLinea.get(b.linea) || {d: 0, t: 0}, m = Math.max(0, ds); L.d += m; L.t += dt; porLinea.set(b.linea, L); red.d += m; red.t += dt;
        }
      }
      hist.set(b.id, n);
    }
    for (const c of hist.keys()) if (!vistos.has(c)) hist.delete(c);
  }
  function elegido(h, cs) {
    const v = cs.filter(k => h.s[k] != null);
    if (cs.length === 1) return v[0] || null;
    const a = v.sort((x, y) => h.av[y] - h.av[x]);
    return a.length && h.av[a[0]] > 50 && (a.length < 2 || h.av[a[0]] - h.av[a[1]] > 50) ? a[0] : null;
  }
  function velocidad(linea) {
    const g = red.d / red.t, L = porLinea.get(linea) || {d: 0, t: 0};
    return Math.max(2.2, Math.min(11, (L.d + g * 900) / (L.t + 900)));
  }
  /* Paradas que le quedan a un coche: [{id, seg, m}], o null si no se puede saber */
  function delCoche(b) {
    const h = hist.get(b.id); if (!h) return null;
    const k = elegido(h, candidatos(b)); if (!k) return null;
    const c = camino(k), s0 = h.s[k], v = velocidad(b.linea), pasado = Math.min(120, Date.now() / 1000 - h.t);
    return {porSalir: s0 < 150 && h.av[k] < 60, paradas: c.id.map((id, i) => ({id, m: c.s[i] - s0, seg: Math.max(0, (c.s[i] - s0) / v - pasado)})).filter(x => x.m > 15)};
  }
  function enParada(id, buses) {
    const out = [];
    for (const b of buses) { if (b.edad > 300) continue; const r = delCoche(b), p = r?.paradas.find(x => x.id === id); if (p && p.seg < 5400) out.push({b, ...p, porSalir: r.porSalir}); }
    return out.sort((x, y) => x.porSalir - y.porSalir || x.seg - y.seg);
  }
  const nombreVar = v => window.VARIANTES_OK ? VARIANTES.v[v]?.[0] || 'no está' : '-';
  function diagnostico(buses) {
    const n = {conocido: 0, tiempo: 0, viejo: 0, urbanas: 0}, mal = [];
    for (const b of buses) {
      if (!BASE.lineas[b.linea]) continue; n.urbanas++;
      const con = window.VARIANTES_OK && VARIANTES.v[b.variante]?.[0] === b.linea, r = delCoche(b);
      n.conocido += +!!con; n.tiempo += +!!r; n.viejo += +(b.edad > 300);
      if (!r && mal.length < 6) mal.push(`${b.linea} coche ${b.id} var ${b.variante} (${nombreVar(b.variante)}) edad ${Math.round(b.edad)}s ${b.ll.map(x => x.toFixed(4))}`);
    }
    return `Coches: ${buses.length} · de líneas urbanas: ${n.urbanas}\nRecorrido conocido: ${n.conocido} · con tiempos: ${n.tiempo}\nSeñal vieja: ${n.viejo} · tabla de recorridos: ${window.VARIANTES_OK ? 'sí' : 'NO'} · vel. ${(red.d / red.t * 3.6).toFixed(1)} km/h\nSin tiempos, por ejemplo:\n${mal.join('\n')}`;
  }
  return {diagnostico, actualizar, delCoche, enParada, velocidad, olvidar: () => { caminos.clear(); hist.clear(); }};
})();
const textoMin = s => s < 75 ? 'Llegando' : `${Math.round(s / 60)} min`;
