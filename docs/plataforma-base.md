# Base de la plataforma: mapa

La Matrix tiene una conexión **de solo lectura** a la base de la plataforma de
Tu Terapia (MariaDB `tuterapiaweb`, `lib/mysql.ts`). Es la misma que usa el
dashboard de marketing. Se lee desde rutas del servidor (`app/api/...`); nunca
desde el navegador.

Este mapa se armó el 2026-11-28 mirando solo la estructura y conteos (ninguna
fila de datos). Para volver a mirarla: `POST /api/talent/plataforma-esquema`
con el JWT de la sesión (temporal, ver más abajo).

## Las tablas que importan para RRHH

| Tabla | Filas aprox. | Qué es |
| --- | --- | --- |
| `login` | 147.000 | Todas las cuentas. `tipo = 2` es terapeuta (≈1.230), `tipo = 1` paciente. `active` (1/0), `paisDominio` (AR/UY/CL), `email`, `creacion`. |
| `terapeutas` | 1.150 | Perfil de cada terapeuta. `id_login` = `login.id` = el número de perfil (el `id` de `therapists` en la Matrix). Nombre, género, nacimiento, teléfono, corriente, estilo, formación, `tipo_atencion` (online / presencial / ambas), `localidadesInfo`, `seleccionable`, `seleccionable_online`, `home`, `horas_disp`, `pacientes`, `sesiones`, rating. |
| `terapeuta_registros` | 9.800 | Registros de la web ("quiero ser terapeuta"). Nombre, apellido, género, nacimiento, teléfono, país, corriente, `tipo_atencion`, `localidadesInfo`, `zona`, `ciudad`, `creacion`. **No tiene mail ni estado**, y `rut` está vacío en todos. AR ≈6.700, UY ≈2.000 (y Chile, que no se usa). |
| `zonas_terapeutas` | 1.130 | Zonas donde atiende presencial cada terapeuta: `idTerapeuta` (= `id_login`), `idZona`, `idDepartamento`, `isoPais`. |
| `zonas` / `departamentos` | 274 / 75 | Barrio (`nombreZona`) y provincia o departamento (`nombreDep`). |
| `terapeutas_log` | 132.000 | Lo que hace cada terapeuta (`accion` 1 a 4) desde febrero 2026. |
| `sesiones`, `pacientes`, `pacientes_log`, `rating`, `encuesta_motivos` | | Los usa la solapa En vivo. |
| `pacientes_decisiones` | 113.000 | Lo que pide cada paciente (género, edad, estilo, modalidad, zonas). |

## Lo que no está

- **El estado de los registros** (pendiente / aprobado / rechazado que se ve
  en el admin, "Registros terapeutas") y **su mail**: no hay ninguna columna
  así en esta base. Lo único que se puede deducir es cuáles terminaron en
  perfil: ≈750 registros de AR y UY tienen un `terapeutas` con el mismo nombre
  y apellido. Pendiente de preguntarle a quien programa la plataforma de dónde
  salen (2026-11-28).
- El número de registro (`idTRegistro`) no es el número de cuenta: coincide
  con alguna cuenta casi siempre, pero por casualidad (las cuentas cubren todos
  los números bajos).

## Lo que ya usa la Matrix

- En vivo: sesiones, pacientes, reseñas, motivos (`app/api/en-vivo/*`).
- Ubicación y modalidad de cada terapeuta: `app/api/talent/ubicaciones`
  (`zonas_terapeutas` + `zonas` + `departamentos` + `terapeutas.tipo_atencion`).

## Temporal

`app/api/talent/plataforma-esquema` devuelve la estructura, conteos por valor
de una columna (solo columnas con pocos valores) y unos conteos fijos sobre
los registros. Nunca filas de datos. Borrar cuando esté la consulta definitiva
de los registros; este mapa queda.
