# Control de Horas e Ingresos

Aplicación web (HTML + JavaScript vanilla + Supabase) para registrar el tiempo trabajado por cliente, calcular las horas e ingresos generados, llevar el control de lo pendiente de cobro y generar recibos imprimibles.

## ✨ Funcionalidades

- **Login real** con usuario y contraseña (Supabase Auth).
- **Dos roles**:
  - `admin`: puede fichar, crear/borrar registros, exportar e importar datos.
  - `viewer`: solo lectura (no ve ni puede usar los botones de escritura).
- **Fichaje en dos modos**:
  - `empresa`: redondeo de minutos 45–59 a la hora completa.
  - `cuenta`: minutos 16–45 suman +0,5 h; más de 45 suman +1 h.
- **Resumen por mes** con totales de horas e ingresos por cliente.
- **Pendientes de cobro**: lista de clientes con importe pendiente (ordenados de mayor a menor) y total general.
- **Recibo imprimible** por cliente y mes (`generarRecibo`).
- **Bloqueo de períodos pagados**: al marcar un registro como pagado se bloquea (`locked = true`) y ya no se puede editar ni borrar. Solo un admin puede desbloquearlo (con confirmación).
- **Respaldo en JSON**: exportar e importar todos los datos.
- **Tiempo real**: los cambios en la base de datos se reflejan al instante en los dispositivos conectados (Supabase Realtime).
- **Modo privacidad**: oculta los importes con un toque.

## 🧩 Requisitos

- Un proyecto en [Supabase](https://supabase.com) (plan gratuito es suficiente).
- Un navegador moderno (Chrome, Edge, Firefox).
- Para el despliegue: una cuenta de GitHub (GitHub Pages).
- No se necesita instalar nada en el equipo para usar la app.

---

## 1) Crear el proyecto en Supabase

1. Entra en [https://supabase.com](https://supabase.com) e inicia sesión.
2. Pulsa **New project**.
3. Elige nombre (p. ej. `control-horas`), una contraseña de base de datos (guárdala) y la región más cercana.
4. Espera a que el proyecto se Aprovisione (1–2 minutos).

## 2) Ejecutar el SQL

1. En el panel del proyecto, abre **SQL Editor → New query**.
2. Copia todo el contenido del archivo **`supabase-schema.sql`** de esta carpeta y pégalo.
3. Pulsa **Run** (o `Ctrl+Enter`). Debe ejecutarse sin errores.

   Esto crea:
   - Las tablas `records`, `profiles` y `clients`.
   - El trigger que crea el perfil de cada usuario con rol `viewer` al registrarse.
   - Las políticas de seguridad (RLS): lectura para autenticados; escritura solo para admin.
   - La sincronización en tiempo real de la tabla `records`.

## 3) Crear los 2 usuarios

1. Ve a **Authentication → Users**.
2. Pulsa **Add user → Create new user**.
3. Escribe el email y la contraseña del primer usuario (p. ej. tu admin).
4. Marca **Auto Confirm User** y pulsa **Create user**.
5. Repite para el segundo usuario (el viewer).

> El trigger creado en el paso 2 inserta automáticamente el perfil de cada usuario con rol `viewer`.

## 4) Asignar el rol admin

1. En **Authentication → Users**, copia el **UID** del usuario que debe ser admin.
2. Vuelve a **SQL Editor** y ejecuta (sustituyendo el UID):

   ```sql
   update public.profiles
   set role = 'admin'
   where user_id = 'PEGA-AQUI-EL-UID';
   ```

3. Comprueba el resultado:

   ```sql
   select user_id, role from public.profiles;
   ```

## 5) Desactivar registros abiertos (recomendado)

1. Ve a **Authentication → Sign In / Providers → Email**.
2. Desactiva **Allow new user signups** (o marca que solo el creador puede añadir usuarios).

   Así, nadie más puede crearse una cuenta: los usuarios solo se añaden desde el panel (paso 3).

## 6) Configurar las credenciales en `app.js`

1. En el panel, ve a **Project Settings (⚙️) → API** (o Data API).
2. Copia la **Project URL** y la **anon / public key**.
3. Abre `app.js` y edita las líneas iniciales:

   ```js
   const SUPABASE_URL = 'https://xxxxxxxx.supabase.co';   // ← tu Project URL
   const SUPABASE_ANON_KEY = 'eyJhbGciOi...';             // ← tu anon/public key
   ```

4. Guarda el archivo.

> La **anon key** está diseñada para usarse en el frontend: es pública pero respetará las políticas RLS.

## 7) Probar la app en local

Los módulos ESM **no funcionan abriendo `index.html` con doble clic** (`file://`). Sirve la carpeta por HTTP, por ejemplo:

```powershell
npx serve .
```

o usa la extensión **Live Server** de VS Code. Abre la URL que te indique (p. ej. `http://localhost:3000`).

---

## 🚀 Desplegar en GitHub Pages

1. Crea un repositorio en GitHub (p. ej. `control-horas`) y sube estos archivos:
   - `index.html`
   - `app.js`
   - `supabase-schema.sql` (opcional, como referencia)
   - `README.md`

   ```powershell
   git init
   git add index.html app.js supabase-schema.sql README.md
   git commit -m "App control de horas"
   git branch -M main
   git remote add origin https://github.com/TU-USUARIO/control-horas.git
   git push -u origin main
   ```

2. En GitHub, ve a **Settings → Pages**.
3. En **Build and deployment → Source**, elige **Deploy from a branch**.
4. En **Branch**, selecciona `main` y la carpeta `/ (root)`. Pulsa **Save**.
5. Espera 1–2 minutos y recarga: la app estará en `https://TU-USUARIO.github.io/control-horas/`.

> Nota: GitHub Pages sirve por HTTPS, así que la app funciona sin cambios adicionales. No hay que configurar nada más en Supabase (la anon key acepta peticiones desde cualquier dominio).

---

## 💾 Respaldo: exportar / importar

- **Exportar** (solo admin): el botón *Exportar JSON* descarga un archivo con **todos los registros y clientes**. Guárdalo como copia de seguridad (correo, nube, USB…).
- **Importar** (solo admin): el botón *Importar JSON* permite seleccionar un archivo exportado previamente y **restaura** esos datos.
  - Útil para migrar de navegador/dispositivo o recuperar datos tras un borrado accidental.
  - El import **añade** los registros del archivo; evita importar el mismo archivo dos veces para no duplicar datos.
- Recomendación: exporta al final de cada mes o antes de operaciones de riesgo (limpieza, importaciones).

## 🔒 Bloqueo de períodos pagados

- Cada registro tiene dos estados: `paid` (pagado) y `locked` (bloqueado).
- Al **marcar un registro como pagado**, se bloquea automáticamente:
  - No se puede **editar** ni **borrar**.
  - El registro queda como comprobante cerrado del período cobrado.
- Para reabrirlo, un **admin** puede usar **Desbloquear** (pide confirmación). Después podrá editarlo o borrarlo con normalidad.
- Los usuarios `viewer` nunca pueden modificar registros; solo ven la información.

---

## ⚠️ Advertencia de seguridad

- **NUNCA uses la `service_role` key en el frontend** (ni en `app.js`, ni en HTML, ni en el repositorio). Esa clave **omite toda la seguridad RLS** y permitiría a cualquiera leer y borrar todos tus datos.
- La única clave que debe ir en el frontend es la **anon/public key**.
- Si publicas el repositorio, revisa que no aparezcan claves: la anon key es segura, la service_role **jamás**.
- Cambios de rol (hacer admin a alguien) se hacen **solo desde el SQL Editor** del panel de Supabase, nunca desde la app.
