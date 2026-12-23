// Configuración de Bondi al Día
const CONFIG = {
  modo: 'vivo',            // 'vivo' = datos reales · 'demo' = ómnibus y avisos de ejemplo
  buses: 'https://old-mountain-eebd.aguarch21.workers.dev',
  supabase: 'https://vxwjxygjdirzxykefzaw.supabase.co',
  clave: 'sb_publishable_M7E5CM1w-VaSXQk9SegSEg_kASWuVEO',  // clave pública, puede estar a la vista
  cadaSeg: 20,             // cada cuánto se actualizan los ómnibus
  // Mapa de fondo. Si la red lo bloquea (como en la oficina), la app usa su propio dibujo de calles.
  mosaicos: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'
};
