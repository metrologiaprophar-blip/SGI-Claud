# SGI Cloud - PROPHAR

Plataforma web para el Sistema de Gestión Integrado de PROPHAR: BPM/GMP farmacéuticas, BPADT
(almacenamiento, distribución y transporte), ISO 9001, ISO/IEC 17025, ISO 14001 e ISO 45001.

- Requisitos del producto: [`PRD.md`](PRD.md)
- Arquitectura, convenciones y comandos: [`CLAUDE.md`](CLAUDE.md)

## Estado

**Fase 9 (Ambiente y SST) completada:** aspectos e impactos, matriz legal con evaluación de cumplimiento, residuos y
gestores (ISO 14001); IPERC, incidentes y accidentes con notificación al IESS, EPP con confirmación firmada,
simulacros y consulta y participación (ISO 45001). Detalle en `PRD.md §20`.

**Fase 8 (Producción y laboratorio) completada:** nueva área Producción con expediente y liberación de lotes por QA,
validaciones (proceso, limpieza, métodos, sistemas computarizados GAMP 5) y monitoreo ambiental de áreas limpias
(límites del Anexo 1); investigaciones OOS/OOT con bloqueo del lote. Detalle en `PRD.md §19`.

**Fase 7 (Dirección, riesgos e indicadores) completada:** contexto (FODA) y partes interesadas, política versionada
aprobada por la dirección, riesgos ICH Q9 con mapa de calor y plan de tratamiento, indicadores y objetivos (manuales o
calculados con datos del sistema), revisión por la dirección con fotografía de datos y revisión anual de producto.
Detalle en `PRD.md §18`.

**Fase 6 (Auditorías, proveedores, quejas y capacitación) completada:** plan anual de auditorías con
autoinspecciones GMP/BPADT (listas de verificación y puntuación), auditorías a proveedores e inspecciones de la
autoridad con hallazgos y CAPA; evaluación ponderada de proveedores, transportistas y clientes; quejas de producto
con farmacovigilancia; cursos, matriz y sesiones de capacitación. Detalle en `PRD.md §17`.

**Fase 5 (Almacén y distribución BPADT) completada:** áreas y sensores, lecturas de temperatura y humedad
(manuales o CSV de datalogger) con excursiones automáticas evaluadas por QA, productos y registros sanitarios,
recepción en cuarentena con liberación firmada, despacho con FEFO y cadena de frío, devoluciones y retiros de
mercado o simulacros con trazabilidad por cliente. Detalle en `PRD.md §16`.

**Fase 4 (Metrología y laboratorio) completada:** equipos y patrones, programa de calibración con regla de
decisión |error| + U ≤ EMP y trazabilidad de patrones, certificados, verificaciones, mantenimiento,
calificaciones IQ/OQ/PQ, ensayos de aptitud (puntuación z) y fuera de servicio con desviación vinculada.
Detalle en `PRD.md §15`.

**Fase 3 (Calidad GMP) completada:** desviaciones (detección → clasificación → investigación → cierre),
CAPA con plan aprobado y verificación de eficacia, y control de cambios con evaluación de impacto y riesgo
(incluida la notificación a ARCSA). Detalle en `PRD.md §14`.

**Fase 2 (control documental GMP) completada:** listado maestro y listas por tipo, versiones,
revisión y aprobación con firma electrónica, lectura obligatoria, bandeja de revisión, mis firmas y
descargas protegidas con verificación SHA-256. Detalle en `PRD.md §13`.

### Fase 1 (núcleo)

- Portal de acceso en dos columnas (ID corporativo + usuario + contraseña), con indicadores de seguridad.
- Español, inglés y portugués.
- Aplicación instalable (PWA) con botón "Instalar".
- "¿Olvidó su clave?" → solicitud que aprueba el administrador (clave temporal + cambio obligatorio).
- Multiempresa con aislamiento forzado por `organizationId`.
- Roles `SUPER_ADMIN`, `ADMIN_EMPRESA`, `USUARIO`.
- Bloqueo tras 5 intentos fallidos, caducidad de clave, historial de 5 claves y cierre por inactividad.
- Registro de auditoría de solo inserción con valor anterior, valor nuevo y motivo.
- Barra superior por áreas: Documentos, Calidad GMP, Metrología, Almacén y distribución, Auditorías, SGI/ISO 9001,
  Más áreas y Administración. Los módulos de fases posteriores muestran "Próximamente".
- Administración: usuarios, solicitudes de clave, registro de auditoría y datos/políticas de la empresa.

## Puesta en marcha

Requisitos: Node.js 22 o superior.

```bash
npm install
cp .env.example .env
```

Genera un secreto y pégalo en `AUTH_SECRET` dentro de `.env`:

```bash
openssl rand -base64 32
```

Crea la base de datos (SQLite por defecto) y los usuarios iniciales:

```bash
npm run db:setup
```

```bash
npm run dev
```

Abre http://localhost:3000 e ingresa con:

| ID corporativo | Usuario | Contraseña inicial |
|---|---|---|
| `PROPHAR` | `admin` | `ChangeMe!2026` |
| `PROPHAR` | `metrologia` | `ChangeMe!2026` |
| `PROPHAR` | `calidad` | `ChangeMe!2026` |
| `PROPHAR` | `bodega` | `ChangeMe!2026` |
| `PROPHAR` | `produccion` | `ChangeMe!2026` |
| `PROPHAR` | `sst` | `ChangeMe!2026` |

Para probar los circuitos: `metrologia` elabora documentos y reporta o investiga desviaciones; `calidad` revisa
documentos y actúa como Garantía de Calidad; `admin` aprueba documentos y también tiene permiso de QA; `bodega`
registra lecturas, recepciones, despachos y devoluciones del almacén.

En el primer acceso el sistema pide cambiar la contraseña. Para definir otras claves iniciales, usa
`SEED_ADMIN_PASSWORD` y `SEED_SUPERADMIN_PASSWORD` en `.env` antes de `npm run db:setup`.

### Con PostgreSQL

```bash
docker compose up -d db
```

En `.env`:

```
DATABASE_PROVIDER=postgresql
DATABASE_URL="postgresql://sgi:sgi@localhost:5432/sgi_cloud?schema=public"
```

```bash
npm run db:setup
```

## Pruebas

```bash
npm run lint
```

```bash
npm run typecheck
```

```bash
npm test
```

```bash
npm run test:e2e
```

`npm test` ejecuta las pruebas unitarias y de integración contra una base SQLite temporal (`test.db`).
`npm run test:e2e` compila la aplicación y recorre en Chromium el login, los idiomas, la PWA, la solicitud
y aprobación de clave, el cambio obligatorio y la gestión de usuarios (`e2e.db`).

## Producción (resumen)

1. PostgreSQL gestionado con copias de seguridad diarias.
2. Variables: `DATABASE_PROVIDER=postgresql`, `DATABASE_URL`, `AUTH_SECRET`, `SEED_*_PASSWORD`, `STORAGE_DIR`
   (carpeta de archivos de documentos: debe respaldarse junto con la base de datos).
3. `npm ci && npm run build && npm run db:deploy && npm run db:seed && npm start`, siempre detrás de HTTPS.
4. Si se usará para registros GMP, PROPHAR debe validar el sistema (ver `PRD.md §5`).
