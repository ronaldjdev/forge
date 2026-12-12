# CHANGELOG

## v1.8.1 — DI manual sin falsos positivos de decoradores (2026-12-12)

### Fixed
- **`scripts/detect.mjs`**: `checkDecorators` ahora es consciente de la estrategia DI. Con `diStrategy = manual` (o `awilix`) no exige `@injectable()`/`@inject()`; valida inyección por constructor, ausencia de service locators (`container.resolve`) e instanciación de colaboradores con `new` fuera del composition root. Si la estrategia detectada usa decoradores pero el código no tiene ninguno, se valida como DI manual en lugar de reportar falsos positivos.
- **`scripts/detect.mjs`**: `resolveDIStrategy()` prioriza la elección explícita en `.forge/config.json`, luego el contexto y por último `package.json`. Acepta decoradores de clase de tsyringe, typedi y NestJS (`@Injectable`, `@Controller`, `@Resolver`, `@Service`, `@Component`) y `@Inject`/`@InjectRepository`, eliminando falsos positivos en proyectos NestJS.
- **`scripts/context.mjs`**: la estrategia guardada en `.forge/config.json` manda sobre la detección de `package.json`.
- **`scripts/forge-config.mjs`**: `--update` ya no sobrescribe un `diStrategy` elegido por el usuario (antes convertía `manual` en `tsyringe` si la dependencia estaba instalada).
- **`scripts/inspect.mjs`**: el check diff-aware pasa el contexto de DI y la categoría se muestra como "DI (inyección de dependencias)".

### Docs
- **`reference/init.md`, `reference/forge.md`**: `experimentalDecorators`/`emitDecoratorMetadata` solo se habilitan si la estrategia DI usa decoradores; se documenta que `diStrategy` es intención del usuario y no debe sobrescribirse.
- **`reference/quench.md`, `reference/inspect.md`, `README.md`**: checklists y categorías de auditoría adaptadas a DI manual y con decoradores.

## v1.8.0 — DDD use cases: CRUD moves to repositories, business actions only (2026-08-14)

### Changed
- **`templates/feature/use-case.ts.md`**: Reescrito como caso de uso de negocio DDD genérico (`<BusinessAction>.uc.ts`). El input es un `Command` de dominio (DTO de intención), no `Partial<Entity>`. Documenta el anti-patrón `CreateX.uc.ts`.
- **`templates/feature/repository-interface.ts.md`**: Puerto de persistencia con métodos de intención (`findById`, `findBy`, `save` upsert, `remove`) — el CRUD técnico deja de ser contrato de dominio.
- **`templates/feature/repository-impl.ts.md`**: El CRUD técnico (create/update/delete/find) vive exclusivamente aquí — único lugar del feature donde se ejecuta contra la BD.
- **`templates/feature/di.ts.md`**: Registra repository + casos de uso de negocio; elimina el registro de `Create/Get/List/Update/Delete`.
- **`templates/feature/controller.ts.md`** y **`routes.ts.md`**: Inyectan casos de uso de negocio con métodos `<action>Handler`; sin `createHandler`/`getById`/`list`/`update`/`delete` CRUD.
- **`templates/feature/test.ts.md`**: Test de caso de uso de negocio con mock del puerto (métodos de intención).
- **`templates/feature/cqrs-query.ts.md`**: Queries nombradas por intención (`<ReadModel>Query`), no `Get<Domain>Query`/`List<Domain>Query`.
- **`templates/feature/acl-repository.ts.md`**: Alineado con el puerto (`findBy`, `remove`, `save`).
- **`reference/patterns.md`**: Use cases = `<BusinessAction>.uc.ts`; nota "CRUD no es un caso de uso — vive en `adapters/out/persistence/repositories/`". Estructura de feature actualizada.
- **`reference/cast.md`**: Gate 1 pregunta por acciones de negocio (no CRUD); estructura, DI wiring y checklist actualizados.
- **`reference/di-strategies.md`, `reference/events.md`, `reference/security-patterns.md`, `reference/testing-patterns.md`, `reference/reforge.md`**: Ejemplos migrados a `RegisterUser`, `CloseAccount`, `IssueCredit`.
- **Perfiles**: `express-mongodb`, `express-postgres`, `express-prisma`, `nestjs-prisma` — `CreateCredit`→`IssueCredit`, `Add.js`→`AddCredit.uc.js`.
- **`templates/agents/`**: `CLAUDE.md` y `.cursorrules` — convención `<BusinessAction>.uc.ts`.
- **`README.md`, `DEVELOP.md`, `AGENTS.md`**: Convención DDD, tagline y checklist Post-Cast actualizados.
- **`scripts/rename.mjs`**: Descripción de regla de use-cases → `<BusinessAction>.uc.ts (intención DDD)`.

### Added
- **`scripts/detect.mjs`, `scripts/inspect.mjs`, `scripts/graph.mjs`, `scripts/armorer.mjs`**: Soporte de **inline ignores** (`forge:ignore` por archivo/línea), números de línea en violaciones de grafo, detección refinada de `.controller.ts`/`.repository.ts`/`.schema.ts` (dot-suffix), skip de dirs de convención (`@types`, `__tests__`, `mocks`, etc.) y dedup de subdirs de capa en `armorer`.
- **`scripts/rename.mjs`**: Reglas extendidas — `aggregations` en persistence repositories, `adapter`/`factory` en `infra/mongodb`, skip de barrel `shared/types/types.ts`.

### Notes
- Retrocompatible: no se eliminan comandos, reglas R1-R14 ni se altera la API exportada de scripts. Los features existentes con `CreateX.uc.ts` siguen funcionando; la nueva convención aplica a scaffolding futuro (`cast`).

---

## v1.7.0 — `init` command, Pre-Init Discovery, Shared Services DI (2026-07-29)

### Added
- **`init` command**: Replaces `forge` (bare) as the setup command. Ejecuta Pre-Init Discovery obligatorio antes de cualquier migración de código. Pregunta al usuario: modelo operativo, equipo, BD, DI strategy, tipo de proyecto, código legacy. Persiste respuestas en `.forge/config.json`.
- **`reference/init.md`**: Documentación completa del comando `init` con Gate 0 (Pre-Init Discovery) en 2 rondas de preguntas, post-discovery actions y flujo de inicialización de 14 pasos.
- **`reference/di-shared-services.md`**: Patrón Service Provider para servicios compartidos entre features. Documenta `service-provider.ts`, orden explícito en `app.ts`, contrato en `shared/contracts/`, variantes manual vs decorators.
- **`templates/feature/service-provider.ts.md`**: Template que genera `register<Domain>Shared(container)` con soporte para DI manual y decorators según `diStrategy`.
- **`DEFAULT_CONFIG`**: Nuevos campos `operatingModel`, `teamSize`, `dbStrategy`, `projectType`, `domains`, `hasLegacyCode`, `initCompleted` para persistir respuestas del Pre-Init Discovery.

### Changed
- **`forge` (bare) → `init`**: El comando `forge` sin argumentos queda reemplazado por `init`. `forge` se mantiene como namespace para subcomandos (`forge hook`, `forge api`, `forge rollback`, `forge state`).
- **`SKILL.md`**: Command routing actualizado — `Setup inicial → init`, bounded-contexts/modular-monolith/idempotencia → `init`. Routing rule: `sugerir init primero`.
- **`command/forge.md`**: Tabla de comandos: `forge --force` → `init (Pre-Init Discovery)`. Sección Build: flujo de 16 pasos con discovery obligatorio.
- **`reference/help.md`**: `forge` → `init` en lista de comandos.
- **`reference/forge.md`**: Redirect note: "reemplazado por `init`".
- **`templates/agents/SKILL.md.template`**: `forge` → `init` en command routing y routing rules.
- **`templates/feature/di.ts.md`**: Simplificado a solo DI interna, referencia a `service-provider.ts` para servicios compartidos.
- **`reference/cast.md`**: Post-Cast DI Wiring actualizado con `di.ts` + `service-provider.ts` + orden en `app.ts`. Checklist validado incluye verificación de `service-provider.ts`.
- **`scripts/pin.mjs`**: `'init'` agregado a `VALID_COMMANDS`.
- **`README.md`**: Documentación de `init`, Servicios Compartidos, contadores actualizados (24 references, 20 templates).

### Notes
- `init` requiere Node ≥ 18 y ejecuta boot sequence full depth.
- Las respuestas del Pre-Init Discovery están disponibles para `cast`, `relocate` y otros comandos via `.forge/config.json`.

---

## v1.6.0 — Performance: file cache + memoization + benchmark suite (2026-07-26)

### Added
- **`scripts/forge-bench.mjs`**: Benchmark suite completo que mide hashSrcDir() vs latestMtime(), buildContext() con/sin caché, getGraph() con/sin caché, allChecks(), boot sequence (spawn e in-process). Flags: `--runs <n>`, `--json`.
- **`scripts/detect.mjs: buildFileCache()`**: Crea un caché de archivos de `src/` una sola vez y lo comparte entre todos los checks (checkLayers, checkDecorators, checkPlatformForDomain, checkDependencies, checkCustomRules, checkNaming, checkImportConventions). Escanea archivos y directorios una sola vez, eliminando I/O redundante.
- **`scripts/detect.mjs: findFilesCached()`**: Wrapper que busca en el fileCache o cae al walk tradicional.

### Changed
- **`scripts/forge-config.mjs`**: `hashSrcDir()` ahora es memoizada (resultado cached por directorio). Nueva función `latestMtime()` que obtiene el mtime más reciente de `src/` en vez de calcular SHA-256 — ~2x más rápido que hashSrcDir(). `saveCache()`/`loadCache()` usan `srcMtime` con backward compat para `srcHash`.
- **`scripts/context.mjs`**: `readPackageJson()` memoizado con `_pkgCache` Map per-process. `detectOrphanCandidates()` y `detectWorkspaces()` reusan el mismo caché.
- **`scripts/forge-boot.mjs`**: Nuevo flag `--bench` que reporta tiempo de cada paso del boot sequence con `performance.now()`.

### Impact
- Boot in-process fresh: ~1.1ms (vs ~60ms con spawn individual) — **~55x más rápido**
- Boot in-process cached: ~286µs — **~210x más rápido**
- Context fresh: ~0.6ms (antes ~6ms por walk redundante)
- Context cached: ~0.2ms (memoización de readPackageJson)
- allChecks: ~240µs con fileCache (escala con features)
- `forge-boot.mjs --bench` permite medir performance en tiempo real

### Fixed
- **`scripts/graph.mjs`**: Severidades corregidas para alinear con documentación — R3 (shared→feature) y R4 (shared→infra) subidas a CRITICAL, R6 (domain→platform) bajada a ERROR, R7 (infra→feature) subida a ERROR. `buildSummary()` movido después de stats (limpieza de código muerto).

---

## v1.5.1 — Score normalization & scoring bug fixes (2026-07-26)

### Fixed
- **`scripts/inspect.mjs`**: Score total normalizado a 100 (antes el max variaba según categorías, ej: 189). `buildReport()` ahora retorna `{ total: normalized, max: 100 }`.
- **`scripts/inspect.mjs`**: `CAT_MAX.platform` corregido de 15 a 14 (max alcanzable real: 2 + 6×2 = 14).
- **`scripts/inspect.mjs`**: Diff mode inconsistencia corregida — defaults `|| 20` → `|| 10` (consistente con `buildReport`).
- **`scripts/inspect.mjs`**: `countBySeverity()` excluye checks `INFO` del conteo de violaciones (INFO no es una violación real).
- **`scripts/detect.mjs`**: `checkPlatformForDomain()` retorna 0/10 cuando no hay platform (antes daba 10/10 sin verificar nada).
- **`scripts/detect.mjs`**: `checkImportConventions()` retorna 0/20 sin features (antes daba 20/20).
- **`scripts/detect.mjs`**: `checkNaming()` retorna 0/10 sin archivos .ts para verificar (antes daba 10/10).
- **`scripts/architecture.mjs`**: CAT_MAX incompleto — agregadas categorías `platformDomain: 10` e `importConventions: 20`; platform 15→14. `totalScore` ahora incluye ambas categorías.

### Impact
- Proyectos greenfield: score baja de ~33% a ~12% (antes obtenían puntos "gratuitos" por categorías sin verificar).
- Score siempre se muestra como `X/100` en todos los modos (full, diff, summary).

---

## v1.4.3 — DI: feature/di.ts como fuente única de registro (2026-07-16)

### Fixed
- **Redundancia DI eliminada**: `feature/di.ts` es ahora la fuente única de registro por feature. Se eliminó el registro duplicado en `app.ts` de los profiles tsyringe (`express-mongodb`, `express-prisma`).
- **`templates/feature/di.ts.md`**: Añadido comentario que establece este archivo como fuente única de registro.
- **`profiles/express-mongodb.md`**: `app.ts` ahora importa `di.ts` de cada feature en vez de registrar dependencias directamente.
- **`profiles/express-prisma.md`**: Referencia actualizada al nuevo patrón.
- **`reference/di-strategies.md`**: Documentado el patrón feature/di.ts como Composition Root delegado.
- **`reference/cast.md`**: Post-cast checklist simplificado — toda feature tiene su `di.ts`.
- **`templates/feature/controller.ts.md`**: Eliminada referencia a `@/setting/dependencies/`.
- **`reference/patterns.md`**: Eliminada referencia a `@/setting/dependencies/`.
- **`scripts/detect.mjs`**: Fix message actualizado para recomendar `./di.js`.
- **`scripts/forgeSmith.mjs`**: Fix message actualizado para recomendar `./di.js`.
- **`AGENTS.md`**: R12 actualizado — genérico para cualquier archivo DI inexistente, no solo `bootstrap.di.js`.
- **`README.md`**: R12 descrito genéricamente.

---

## v1.4.2 — Instalación por agente con templates aislados (2026-07-03)

### Added
- **`cli.js`**: Función `cleanAgentTemplates(skillDest, keepAgent)` que elimina los subdirectorios de `templates/agents/` que no corresponden al agente instalado. Invocada en `installOpenCode()` (conserva `opencode/`) y `installAgentTemplates()` (conserva el template del agente).
- **`wizard.mjs`**: Función `cleanAgentTemplates()` idéntica. Invocada en `installAgentTemplates()`, `opencode-global`, `opencode-project` y ruta personalizada.

### Changed
- Al instalar `--opencode`, el directorio `templates/agents/` solo contiene `opencode/` + `SKILL.md.template` (antes copiaba claude/, cursor/, codex/, gemini/, agents/).
- Al instalar cualquier otro agente (`--cursor`, `--claude`, `--codex`, `--gemini`), solo se conserva el template del agente correspondiente.
- **`README.md`**: Badge v1.4.1 → v1.4.2.

---

## v1.4.1 — Wizard Path Rendering Fix & Multi-Agent Consistency (2026-07-02)

### Fixed
- **`wizard.mjs`**: `installAgentTemplates()` no llamaba a `renderSkillPaths()`, por lo que el wizard instalaba el skill con `{{AGENT_PATH}}` literal para Claude, Cursor, Codex, Gemini y Agents. Ahora cada agente recibe paths específicos (`.claude/skills/forge/`, `.gemini/skills/forge/`, etc.).
- **`wizard.mjs`**: Los paths de OpenCode global y project también omitían `renderSkillPaths()`. Corregido con `skillPath` dinámico.
- **`reference/*.md`**: Todas las referencias a scripts que usaban `scripts/name.mjs` o nombres sin path fueron migradas a `{{AGENT_PATH}}/scripts/name.mjs` (forge, inspect, inscribe, chain, evolutionary-architecture, quench, adr, cohesion-checklist, architectural-depth-checklist, hooks, cast).
- **`SKILL.md.template`**: Sincronizado con los mismos patrones `{{AGENT_PATH}}/scripts/...` en boot sequence, routing table, execution flow, module index y test table.

### Added
- **`templates/agents/opencode/SKILL.md`**: Template wrapper para OpenCode, consistente con los otros agentes.
- **`wizard.mjs`**: Entrada `opencode: ".opencode/skills/forge"` en `AGENT_SKILL_PATHS`.

### Changed
- **`README.md`**: Badge v1.4.0 → v1.4.1.

---

## v1.4.0 — Forge Init, Auto-Fix Iterativo & Inspect Full Default (2026-07-02)

### Added
- **`forge forge` (init)**: Flujo expandido a 11 pasos con configuración persistente: `context` → `bootstrap` → `mkdir src/features/` → `forge-config --init` → `forge-config --update` → verificar `tsconfig.json` decorators → `armorer` → `graph` → `chain` → `detect --summary` → `architecture`. Crea `.forge/config.json`, `.forge/state.json`, `src/features/`, y habilita decorators en tsconfig.
- **`quench --auto`**: Nueva flag que ejecuta un ciclo iterativo de fix → re-detect → fix hasta estabilizar todas las violaciones auto-corregibles. Reporta total corregido por iteración y violaciones restantes con desglose por severidad.
- **`command/forge.md`**: Flag `--force` para `forge` init, flag `--auto` para `quench`.
- **`SKILL.md`**: Documentación de flag `--auto` en tabla de flags.
- **`reference/forge.md`**: Flujo expandido de 10 a 14 pasos, output esperado actualizado con 4 nuevas entradas.

### Fixed
- **`scripts/inspect.mjs`**: Modo por defecto cambiado de `--diff` a `--full`. Ahora `inspect` sin flags ejecuta un análisis completo del proyecto. Para diff explícito usar `--diff`. Si no hay cambios en diff, sugiere `inspect --full`.
- **`scripts/inspect.mjs`**: Ahora usa `detectFeaturesOnSrc()` (todos los features en `src/features/`) en vez de `ctx.features.migrated`, igual que `quench`. Verifica duplicados y reglas arquitectónicas en todos los features.
- **`scripts/forge-boot.mjs`**: Agregado CLI guard `if (process.argv[1]...)` para evitar ejecución al importar.
- **`scripts/forgeSentinel-lib.mjs`**: Eliminado parámetro `strict` no utilizado en `runSentinelCheck()`.
- **`scripts/update.mjs`**: Versión ahora se lee dinámicamente desde `package.json` en vez de hardcodearse.

### Changed
- **`README.md`**: Badge v1.3.6 → v1.4.0.

---

## v1.3.6 — Multi-Agent Path Resolution Fix (2026-07-02)

### Fixed
- **`command/forge.md`**: Todos los paths a scripts hardcodeados a `.opencode/skills/forge/` fueron reemplazados por el placeholder `{{AGENT_PATH}}`, que se renderiza con el path específico del agente durante la instalación. `/forge reforge` ahora funciona desde cualquier agente (Claude, Cursor, Gemini, etc.).
- **`SKILL.md`**: Boot sequence y test command actualizados con `{{AGENT_PATH}}`.
- **`reference/*.md`**: Todos los paths de ejemplo en reference docs ahora usan `{{AGENT_PATH}}`.
- **`src/cli.js`**: Nueva función `renderSkillPaths()` que recorre recursivamente los `.md` copiados y reemplaza `{{AGENT_PATH}}` con el path del agente (`.claude/skills/forge/`, `.gemini/skills/forge/`, etc.). Se ejecuta tanto en `installOpenCode()` como en `installAgentTemplates()`.

### Changed
- **`README.md`**: Badge v1.3.5 → v1.3.6.

### Notes
- Los scripts runtime (`scripts/*.mjs`) mantienen `.opencode/skills/forge/` en mensajes de error/uso por ser paths del entorno original de desarrollo.

---

## v1.3.5 — R13 Platform Domain Guard & Legacy Cleanup (2026-07-02)

### Added
- **R13 (CRITICAL)**: Nueva regla arquitectónica que detecta artefactos de dominio (`.entity`, `.uc`, `.mapper`, `.port`) dentro de `src/platform/`. Platform es exclusivamente backbone técnico.
- **`reference/reforge.md`**, **`reference/relocate.md`**: Tablas explícitas de qué pertenece a Platform vs Features. Advertencia de que lógica de dominio en platform viola R2 y R13.
- **`reference/principles.md`**: Principio 12 extendido con advertencia R13.
- **`SKILL.md`**: Nueva sección `⚠️ Regla de Platform: Sin lógica de dominio` en routing rules.
- **`scripts/detect.mjs: checkPlatformForDomain()`**: Escanea archivos en `platform/` por naming de dominio y terminología de negocio. Integrado en `allChecks()`.
- **`scripts/armorer.mjs: detectMisplaced()`**: Detecta archivos con sufijos de dominio en `platform/` e imports `from 'features/'` dentro de `platform/` como mal ubicados.
- **`scripts/rename.mjs: computeExpectedName()`**: Rechaza archivos con sufijos de dominio dentro de `platform/` con violación R13.
- **`scripts/registry/rules.mjs`**: R13 agregada al array de built-in rules (R1-R9+R13 = 10 reglas).
- **`scripts/inspect.mjs`**: Nueva categoría `platformDomain` en CAT_NAMES/CAT_MAX.

### Changed
- **`reference/reforge.md`**: Flujo Caso B extendido con paso 8 de limpieza legacy (eliminar archivos originales, barrel files, directorios vacíos) y paso 11 de `forge armorer`.
- **`reference/relocate.md`**: Flujo extendido con limpieza detallada por directorio legacy (use-cases, controllers, domain, setting/dependencies) y paso 9 de `forge armorer`.
- **`tests/core.test.mjs`**: Test de reglas actualizado de 9 a 10 (R1-R9 + R13).
- **`README.md`**: Badge v1.3.4 → v1.3.5.

### Notes
- `forge inspect` y `forge quench` ahora reportan violaciones R13 si hay lógica de dominio en `platform/`.
- `forge armorer` detecta archivos mal ubicados en `platform/` con sufijos de dominio.
- `relocate` y `reforge` ahora exigen eliminar estructura legacy después de migrar.

---

## v1.3.4 — Import Rules R10-R12, DI & Test Templates, Post-Cast Checklist (2026-07-02)

### Added
- **`templates/feature/di.ts.md`**: Template de contenedor DI con imports relativos `.js`,
  nota de `useValue` para Mongoose `model()` y entity sharing.
- **`templates/feature/test.ts.md`**: Template de tests con `node:test`, imports `.js`,
  `as const`, non-null assertion `!`, `as any` para `_id`.
- **`scripts/detect.mjs: checkImportConventions`**: Nuevos checks —
  R10 (bare specifiers), R11 (extensión `.ts`), R12 (bootstrap.di.js),
  R12b (registerSingleton + model()).
- **`scripts/forgeSmith.mjs: checkProposedContentViolations`**: Pre-guard que
  DENIEGA escrituras con R10/R11/R12 antes de que lleguen al disco.
- **`reference/cast.md`**: 4 secciones post-cast obligatorias:
  Entity Discovery, DI Wiring, Tests, Import Validation Checklist.
- **`reference/patterns.md`**: Sección "Import Conventions (OBLIGATORIO)"
  con reglas detalladas y ejemplos correctos/incorrectos.
- **`AGENTS.md`**: Tabla R10–R12, Post-Cast Checklist con 6 pasos.

### Fixed
- **`templates/feature/controller.ts.md`**: Imports corregidos de `../../../` a
  `../../` (depth correcto). Notas sobre entity sharing, método `createHandler`,
  DI wiring.
- **`templates/feature/repository-impl.ts.md`**: Import de mapper corregido
  (`../../../` → `../../`). Nota sobre entidad compartida.
- **`templates/feature/use-case.ts.md`**, **`mapper.ts.md`**,
  **`schema.ts.md`**, **`routes.ts.md`**: Notas sobre entity sharing vía
  `@/domain/`, uso de `register({ useValue })`, consistencia de nombres
  de método controller/routes.
- **`update.mjs`**: `CURRENT_VERSION` actualizado de `"1.0.2"` a `"1.3.4"`.

### Changed
- **`README.md`**: Badge v1.3.2 → v1.3.4, tabla quench extendida a R10-R12,
  score inspect de 110pts a 130pts, templates count 17 → 19.

### Notes
- Projects with bare specifiers or `.ts` imports will now show ERROR in `quench`.
- `forgeSmith` may deny writes that previously passed.

---

## v1.3.3 — Fix I-prefix PascalCase en inspector (2026-06-30)

### Fixed
- **`rename.mjs`: Falso positivo con prefijo `I`**: `toPascalCase` aplanaba la letra tras `I` (ej. `ILogger.port.ts` → `Ilogger.port.ts`). Nuevo helper `toPascalCaseI` preserva la mayúscula en prefijos de interfaz. Afectaba a `domain/port`, `domain/entities` y `shared/contracts`.

---

## v1.3.2 — Domain Subdirectory Structure & Port Support (2026-06-30)

### Added
- **`rename.mjs`: Subdirectory domain structure**: `domain/entities/` y `domain/repositories/` como ubicaciones preferidas. `rename.mjs --all` migra automáticamente archivos planos a subdirectorios.
- **`rename.mjs`: `mkdirSync` automático**: Crea directorios `entities/` o `repositories/` si no existen durante el rename.
- **`rename.mjs`: Soporte `port` en domain**: Nuevo patrón `<Name>.port.ts` para interfaces de puerto en la capa de dominio.
- **`detect.mjs`: Validación de subdirectorios**: Reconoce `domain/entities/*.entity.ts` y `domain/repositories/*.repository.ts`; emite WARNING si encuentra archivos planos sugiriendo migración.

### Fixed
- **`rename.mjs --all`**: Bug de dobles extensiones (`.uc.uc.ts`, `.config.config.ts`) corregido. El handler de use-cases ahora extrae el sufijo `.uc` antes de aplicar `toPascalCase`.
- **ACL templates**: Nombres estandarizados (`ISagaRepository` → `ISagaRepository.repository.js`, `<Domain>Entity.js` → `<Domain>.entity.js`) con imports actualizados.

### Changed
- **Feature templates**: 9 templates actualizados con rutas a `domain/entities/` y `domain/repositories/`.
- **Estructura de feature recomendada**: Ahora `domain/entities/`, `domain/repositories/`, `domain/errors/`, `domain/events/` como subdirectorios estándar.

---

## v1.3.1 — Bugfixes, New Templates & Interactive Flags (2026-06-29)

### Fixed (16 issues)
- **R1-R5 fix suggestions**: Mensajes de fix ahora mapean correctamente a cada regla arquitectónica
- **checkCustomRules**: Ahora itera archivos reales de features en vez de strings vacías
- **rollback.mjs**: `import.meta.url` convertido con `fileURLToPath` — `forge rollback` ya no falla en verify
- **`--severity` filter**: Ahora filtra correctamente la salida en lugar de ser ignorado
- **graph.mjs**: `hasCycles` incluido en stats — ciclo de dependencias ahora se reporta vía `graph.stats.hasCycles`
- **inspect.mjs diff mode**: `maxScore` ahora es dinámico desde `CAT_MAX` en vez de hardcodeado a 60
- **forge-state / forge-config**: Score dinámico en vez de `/110` hardcodeado
- **architecture.mjs**: `maxScore` incluye todas las categorías (decorators, customRules, naming)
- **forge-boot.mjs**: `category` guarda el nombre string en vez del objeto entero
- **inspect.mjs**: `renderScoreBar` renombrado para evitar shadowing de import
- **architecture.mjs**: Agregado `process.argv[1]` guard
- **parse-imports.mjs**: Código muerto eliminado (segundo `parseWithAST` inalcanzable)
- **rollback.mjs + forge-config.mjs**: `/110` hardcodeado reemplazado por valor dinámico

### Added
- **forge-boot.mjs**: Boot orchestrator con profundidades minimal/standard/full y caché en `.forge/cache/`
- **recommendation-engine.mjs**: Pipeline automático post-auditoría con comandos sugeridos por severidad
- **14 reference docs**: ADR, Anti-Corruption Layer, API Versioning, Architectural Depth, Bounded Contexts, Cohesion Checklist, CQRS, Evolutionary Architecture, Idempotency, Modular Monolith, Sagas, Transactional Outbox, Architecture Template
- **6 feature templates**: acl-gateway, acl-repository, acl-translator, cqrs-query, outbox-repository, saga-orchestrator
- **1 platform template**: outbox-relayer
- **Flags interactivos**: Cada comando con flags (inspect, assay, graph, chain, quench, reforge, inscribe) ahora pregunta al usuario qué flags usar si no se pasan explícitamente

### Changed
- **CLI commands**: 14 comandos generados (antes 10) — se agregaron assay, graph, armorer, bootstrap
- **Todas las reference docs**: Frontmatter unificado con description y agent type
- **Tests**: 46 tests (antes 31), todos pasando

---

## v1.3.0-beta — Multi-Agent Hooks & npx Install (2026-06-26)

### Added
- **forgeSentinel** (PostToolUse): hook que analiza arquitectura automáticamente tras cada escritura en Claude Code, Codex CLI y agentes genéricos
- **forgeSmith** (preToolUse, Cursor): gate que puede DENEGAR escrituras con violaciones CRITICAL/ERROR antes de que ocurran
- **forgeSmith-admin**: gestión de hooks (on/off/status) para Cursor
- **forgeSentinel-lib**: lógica compartida entre hooks
- **posttool.mjs**: wrapper deprecated para compatibilidad hacia atrás
- **SKILL.md.template**: parametrización con `{{AGENT_PATH}}` — SKILL.md renderizado por agente sin duplicación
- **Templates por agente**: CLAUDE.md, .cursorrules, hooks.json, SKILL.md para Claude, Cursor, Codex, Gemini y agentes genéricos
- **Soporte npx probado**: `npx @ronaldjdevfs/forge install` funciona desde tarball (validado en temp dir)
- **Scripts de test**: `pnpm test:forgeSentinel`, `pnpm test:forgeSmith`, `pnpm test:pin`, `pnpm test:all`

### Changed
- Eliminada self-reference dependency (`@ronaldjdevfs/forge: link:`) para permitir publicación limpia en npm
- `install --all` despliega hooks funcionales en los 5 agentes simultáneamente

### Removed
- Dependencia `"@ronaldjdevfs/forge": "link:..."` para publish

---

## v1.2.0 — Interactive Installer & Multi-Agent (2026-06-26)

### Added
- **Wizard interactivo de instalación** con @clack/prompts (7 fases: bienvenida, detección, selección, resumen, instalación)
- **Soporte multi-agente (beta)**: OpenCode, Cursor, Claude Code, GitHub Copilot, Codex CLI
- **Instalación directa** con flags: `--opencode`, `--cursor`, `--claude`, `--all`, `--global`
- **Detección automática** de agentes compatibles en el sistema
- **Archivos compatibility**: `CLAUDE.md`, `.cursorrules`, `.github/copilot-instructions.md`

### Changed
- Optimización de velocidad de instalación: `fs.cpSync` nativo, eliminación de delays artificiales
- Pasos de instalación consolidados (de 5–7 a 2–3 por agente)
- Flujo del wizard simplificado: eliminadas fases de scope y versión (código muerto)
- Limpieza de imports no utilizados

### Removed
- Soporte de symlink (obsoleto)

---

## v1.1.0 — AOS Evolution (2026-06-25)

### Nuevos módulos (11 scripts)

- **`scripts/formatter.mjs`** — Output unificado con colores, JSON, scoreBar, formatCheck, formatViolation
- **`scripts/registry/rules.mjs`** — Anti-pattern registry desacoplado con R1-R9 + custom rules desde `.forge/rules.json`
- **`scripts/assay.mjs`** — Ensayo arquitectónico multi-persona (Bezos, Fowler, Hacker, PM, Arquitecta Senior)
- **`scripts/posttool.mjs`** — PostToolUse hook con `--reminder` (no bloqueante) y `--strict` (exit code 1)
- **`scripts/forge-config.mjs`** — Persistencia de config, estado e histórico de auditorías
- **`scripts/forge-state.mjs`** — CLI wrapper de estado post-auditoría
- **`scripts/forge-signals.mjs`** — Manejo de señales (SIGINT, SIGTERM)
- **`scripts/forge-api.mjs`** — Validación de contratos API
- **`scripts/hook.mjs`** — Gestión de git pre-commit hook
- **`scripts/pin.mjs`** — Shortcuts de navegación (nail/unnail)
- **`scripts/parse-imports.mjs`** — Parsing de imports ESM
- **`scripts/rename.mjs`** — Renombrado bulk con actualización de imports
- **`scripts/rollback.mjs`** — Backup & restore para relocate/reforge
- **`scripts/update.mjs`** — Verificador de actualizaciones

### Nuevas capacidades

- **Inline ignores**: `// forge-ignore-next-line` y `// forge-ignore: R1, R8` para excepcionar reglas línea por línea
- **`--fix` automático**: Auto-corrige missing `@injectable()`, tsconfig, naming violations, `container.resolve()`, `reflect-metadata`
- **`--show-ignores`**: Lista todos los inline ignores encontrados en el código
- **Multi-persona review**: 5 perspectivas arquitectónicas en un solo comando
- **PostToolUse hook**: Análisis automático post-escritura de archivos

### Perfiles tecnológicos (5 → 10)

- `express-drizzle`: Express + PostgreSQL + Drizzle ORM + tsyringe
- `fastify-mongodb`: Fastify + MongoDB + Mongoose + Manual DI
- `fastify-prisma`: Fastify + PostgreSQL + Prisma + Manual DI
- `nestjs-mongodb`: NestJS + MongoDB + Mongoose + NestJS DI
- `nestjs-postgres`: NestJS + PostgreSQL + Prisma + NestJS DI

### Templates (8 → 11 feature templates)

- Nuevos: `domain-error.ts.md`, `domain-event.ts.md`, `event-handler.ts.md`
- use-case template ahora incluye eventos de dominio, errores de dominio y event bus opcionales

### Documentación (15 → 22 references)

- Nuevas: `api-design.md`, `assay.md`, `data-patterns.md`, `di-strategies.md`, `errors.md`, `events.md`, `help.md`, `hooks.md`, `observability.md`, `security-patterns.md`, `testing-patterns.md`
- `SKILL.md` reescrito: streamlined, 19 comandos en routing, 24 módulos en index, tabla de tests

### Tests (14 → 31 tests, 10 suites)

- formatter.mjs: 4 tests
- registry/rules.mjs: 4 tests
- detect.mjs inline ignores: 5 tests
- posttool.mjs: 1 test
- assay.mjs: 4 tests
- profile.mjs expandido a 8 tests

### Cambios en comandos

- `forge-state` → `forge state` (flags sin cambio)
- `forge-api` → `forge api`
- `hook` → `forge hook`
- `rollback` → `forge rollback`
- `update` → `forge update`
- `pin` → `nail`
- `unpin` → `unnail`
- Nuevo: `forge --help` con lista completa de comandos

### Mejoras internas

- `context.mjs`: Detección de monorepos (pnpm-workspace, turborepo, nx, lerna), workspaces
- `detect.mjs`: Integración con formatter, custom rules, naming checks
- `inspect.mjs`: `--diff` mode, sugerencias contextuales, persistencia de estado
- `graph.mjs`: Uso de `parseImportPaths` en lugar de regex inline
- `profile.mjs`: Perfil `express-drizzle`, detección de paquetes complementarios, `--suggest`

---

## v1.0.2 (2026-06-20)

- chore: update homepage to GitHub Pages site

## v1.0.1 (2026-06-20)

- chore: fix scope to match npm user @ronaldjdevfs

## v1.0.0 (2026-06-20)

- chore: prepare for npm public release
- docs: update README with BAOS architecture model and add DEVELOP.md
- feat: BAOS evolution — Platform/Features/Shared/Infra layers, ownership, naming patterns
- docs(README): robustecer documentación con secciones detalladas y logo
- Initial commit: Forge Architecture OS skill
