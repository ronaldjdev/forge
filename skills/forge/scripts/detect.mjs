#!/usr/bin/env node

import { join, relative, basename } from "path";
import { readFileSync, existsSync, readdirSync, statSync, writeFileSync, renameSync, mkdirSync } from "fs";
import { getGraph } from "./graph.mjs";
import { buildOwnershipReport } from "./armorer.mjs";
import { parseImportsWithLines } from "./parse-imports.mjs";
import { detectNamingViolations, computeExpectedName } from "./rename.mjs";
import { formatViolation, formatCheck, GREEN, RED, YELLOW, CYAN, BOLD, RESET, DIM, GRAY } from "./formatter.mjs";
import { buildPipeline, printPipeline } from "./recommendation-engine.mjs";

const ROOT = process.cwd();
const SRC = join(ROOT, "src");
const FEATURES = join(SRC, "features");

const INJECT_RE = /@(?:inject|Inject|InjectRepository)\s*\([^)]+\)/g;
// Acepta decoradores de clase de tsyringe, typedi y NestJS
const CLASS_DECORATOR_RE = /@(?:injectable|Injectable|Service|Controller|Resolver|Component)\s*\(/;
const DECORATOR_USAGE_RE = /@(?:injectable|Injectable|Service|Controller|Resolver|Component|inject|Inject|InjectRepository)\s*\(/;
const SERVICE_LOCATOR_RE = /\b(?:container|locator|serviceLocator|rootContainer)\s*\.\s*resolve\s*(?:<[^>]*>)?\s*\(/;
const DIRECT_INSTANTIATION_RE = /\bnew\s+[A-Z]\w*(?:Repository|Service|UseCase|Adapter|Gateway|Client|Logger|EventBus)\s*\(/;
const HAS_CTOR_DEPS_RE = /constructor\s*\([^)]*[A-Za-z_$]/;
const DECORATOR_DI_STRATEGIES = new Set(["tsyringe", "typedi", "framework"]);
const BD_MODEL_RE = /\b\w+Model\s*\.\s*(find|findOne|findById|create|insertMany|updateOne|updateMany|deleteOne|deleteMany|aggregate|save|lean)\s*\(/g;
const LOGIC_KEYWORDS_RE = /\b(if|for|while|switch|catch|throw|return)\s*\(/g;

const SEVERITY = {
  CRITICAL: "CRITICAL",
  ERROR: "ERROR",
  WARNING: "WARNING",
  INFO: "INFO",
  SUGGESTION: "SUGGESTION",
};

function read(path) {
  try {
    return readFileSync(path, "utf-8");
  } catch {
    return null;
  }
}

function exists(path) {
  return existsSync(path);
}

function isDir(path) {
  return existsSync(path) && statSync(path).isDirectory();
}

function listDir(path) {
  try {
    return readdirSync(path);
  } catch {
    return [];
  }
}

function findFiles(dir, ext, maxDepth = 5) {
  const results = [];
  function walk(d, depth) {
    if (depth > maxDepth) return;
    try {
      for (const entry of readdirSync(d)) {
        const full = join(d, entry);
        if (statSync(full).isDirectory()) {
          walk(full, depth + 1);
        } else if (entry.endsWith(ext)) {
          results.push(full);
        }
      }
    } catch { /* skip */ }
  }
  if (existsSync(dir)) walk(dir, 0);
  return results;
}

/**
 * Build a file cache by walking src/ once.
 * Returns { files: Map<path, content>, dirs: Map<dir, string[]> }
 * Eliminates redundant I/O across multiple check functions.
 */
function buildFileCache(srcDir = SRC, maxDepth = 6) {
  const files = new Map();
  const dirs = new Map();

  function walk(dir, depth) {
    if (depth > maxDepth) return;
    const paths = [];
    try {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) {
          paths.push(full);
          walk(full, depth + 1);
        } else if (entry.name.endsWith(".ts") || entry.name.endsWith(".js")) {
          try {
            files.set(full, readFileSync(full, "utf-8"));
          } catch { /* skip */ }
          paths.push(full);
        }
      }
    } catch { /* skip */ }
    dirs.set(dir, paths);
  }

  if (existsSync(srcDir)) walk(srcDir, 0);
  return { files, dirs };
}

/**
 * Find files using cache when available, fallback to filesystem walk.
 */
function findFilesCached(dir, ext, maxDepth = 5, fileCache = null) {
  if (fileCache && ext) {
    const results = [];
    function walk(d, depth) {
      if (depth > maxDepth) return;
      const entries = fileCache.dirs.get(d);
      if (!entries) return;
      for (const full of entries) {
        const name = full.split("/").pop();
        if (fileCache.files.has(full) && name.endsWith(ext)) {
          results.push(full);
        } else if (!fileCache.files.has(full)) {
          // It's a directory — recurse
          walk(full, depth + 1);
        }
      }
    }
    walk(dir, 0);
    return results;
  }
  // Fallback to original
  return findFiles(dir, ext, maxDepth);
}

export function detectFeaturesOnSrc() {
  if (!isDir(FEATURES)) return [];
  return listDir(FEATURES).filter((f) => isDir(join(FEATURES, f)));
}

function detectLegacyFeatures() {
  const legacy = [];
  const ucBase = join(SRC, "application", "use-cases");
  const ctrlDir = join(SRC, "adapters", "in", "http", "controllers");
  const seen = new Set();
  for (const sub of listDir(ucBase)) {
    if (isDir(join(ucBase, sub))) { legacy.push(sub); seen.add(sub); }
  }
  for (const file of listDir(ctrlDir)) {
    const m = file.match(/^(.+)\.controller\.(ts|js)$/);
    if (m && !seen.has(m[1])) { legacy.push(m[1]); seen.add(m[1]); }
  }
  return legacy;
}

function parseImports(content, filePath) {
  return parseImportsWithLines(content, filePath);
}

function hasDecorator(content, decoratorRe) {
  decoratorRe.lastIndex = 0;
  return decoratorRe.test(content);
}

/**
 * Detección de estrategia DI desde package.json, usada como fallback
 * cuando no hay contexto ni configuración explícita.
 */
function detectDIFromPackage(root = ROOT) {
  try {
    const raw = read(join(root, "package.json"));
    if (!raw) return "manual";
    const pkg = JSON.parse(raw);
    const deps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
    if (deps["@nestjs/core"]) return "framework";
    if (deps["tsyringe"]) return "tsyringe";
    if (deps["typedi"]) return "typedi";
    if (deps["awilix"]) return "awilix";
  } catch { /* package.json ausente o inválido */ }
  return "manual";
}

function readConfiguredDI(root = ROOT) {
  try {
    const raw = read(join(root, ".forge", "config.json"));
    return raw ? JSON.parse(raw).diStrategy || null : null;
  } catch {
    return null;
  }
}

/**
 * Resuelve la estrategia DI efectiva.
 * Prioridad: configuración explícita (.forge/config.json → elección del usuario)
 * → contexto detectado → package.json. Así, si el usuario escogió DI manual,
 * los checks no exigen decoradores.
 */
export function resolveDIStrategy(ctx = null) {
  return readConfiguredDI() || ctx?.diStrategy || detectDIFromPackage();
}

function usesDecoratorDI(files, readF) {
  return files.some((f) => {
    const content = readF(f);
    return content ? DECORATOR_USAGE_RE.test(content) : false;
  });
}

function hasFile(dir, pattern) {
  return listDir(dir).some((f) => f.match(pattern));
}

function hasSubdir(dir, sub) {
  return isDir(join(dir, sub));
}

function severity(label, sev) {
  return { severity: sev, label };
}

// ── Inline Ignores ──

/**
 * Parse all forge-ignore comments in a file.
 * Returns a Set of rule IDs that should be ignored for each line.
 */
export function parseInlineIgnores(content) {
  const ignores = {}; // lineNumber → Set<ruleId>
  const lines = content.split("\n");

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();

    // // forge-ignore-next-line
    if (trimmed.includes("// forge-ignore-next-line")) {
      const targetLine = i + 2; // next line is 1-indexed
      if (!ignores[targetLine]) ignores[targetLine] = new Set();
      ignores[targetLine].add("*");
      continue;
    }

    // // forge-ignore: R1, R3  (applies to current line)
    const match = trimmed.match(/\/\/\s*forge-ignore:\s*(.+)/);
    if (match) {
      if (!ignores[i + 1]) ignores[i + 1] = new Set();
      const rules = match[1].split(",").map(r => r.trim().toUpperCase());
      for (const r of rules) ignores[i + 1].add(r);
    }
  }

  return ignores;
}

/**
 * Load inline ignores for all .ts/.mjs files in a directory (recursive).
 * Returns Map<filePath, Map<lineNumber, Set<ruleId>>>
 */
export function loadAllInlineIgnores(dir, maxDepth = 10) {
  const allIgnores = new Map();

  function walk(d, depth) {
    if (depth > maxDepth) return;
    try {
      for (const entry of readdirSync(d, { withFileTypes: true })) {
        const full = join(d, entry.name);
        if (entry.isDirectory()) {
          walk(full, depth + 1);
        } else if (entry.name.endsWith(".ts") || entry.name.endsWith(".mjs") || entry.name.endsWith(".js")) {
          const content = read(full);
          if (!content) continue;
          const ignores = parseInlineIgnores(content);
          if (Object.keys(ignores).length > 0) {
            allIgnores.set(full, ignores);
          }
        }
      }
    } catch { /* skip */ }
  }

  if (existsSync(dir)) walk(dir, 0);
  return allIgnores;
}

/**
 * Check if a violation should be ignored based on inline ignores.
 */
export function isIgnored(violation, allIgnores) {
  if (!violation.detail) return false;
  const filePath = violation.detail.split(":")[0];
  const lineMatch = violation.detail.match(/:(\d+)/);
  if (!lineMatch) return false;

  const line = parseInt(lineMatch[1], 10);
  const fileIgnores = allIgnores.get(filePath) || allIgnores.get(join(ROOT, filePath));
  if (!fileIgnores) return false;

  const lineIgnores = fileIgnores[line];
  if (!lineIgnores) return false;

  if (lineIgnores.has("*")) return true;

  const ruleMatch = violation.label.match(/\[([^\]]+)\]/);
  if (ruleMatch) {
    const ruleId = ruleMatch[1].toUpperCase();
    if (lineIgnores.has(ruleId)) return true;
  }

  // Also check if the violation's rule id is in the ignores
  if (violation.rule && lineIgnores.has(violation.rule.toUpperCase())) return true;

  return false;
}

/* ── Checks ── */

export function checkStructure(features) {
  const checks = [];
  let score = 0;

  if (isDir(FEATURES)) {
    checks.push({ ...severity("src/features/ existe", SEVERITY.INFO), pass: true });
    score += 2;
  } else {
    checks.push({ ...severity("src/features/ no existe", SEVERITY.ERROR), pass: false, fix: "Crear src/features/ directorio" });
  }

  for (const feat of features) {
    const fDir = join(FEATURES, feat);
    let featScore = 0;

    if (hasSubdir(fDir, "domain")) {
      const dDir = join(fDir, "domain");
      const entitiesDir = join(dDir, "entities");
      const reposDir = join(dDir, "repositories");

      // Check domain/entities/ subdirectory (preferred)
      if (hasSubdir(dDir, "entities") && hasFile(entitiesDir, /\.entity\.ts$/)) {
        checks.push({ ...severity(`${feat}: domain/entities/<Name>.entity.ts`, SEVERITY.INFO), pass: true });
        featScore += 3;
      } else if (hasFile(dDir, /\.entity\.ts$/)) {
        checks.push({ ...severity(`${feat}: domain/<Name>.entity.ts (plano — migrar a domain/entities/)`, SEVERITY.WARNING), pass: false, fix: `Mover a ${feat}/domain/entities/` });
        featScore += 1;
      } else {
        checks.push({ ...severity(`${feat}: falta entity en domain/`, SEVERITY.ERROR), pass: false, fix: `Crear ${feat}/domain/entities/<Name>.entity.ts` });
      }

      // Check domain/repositories/ subdirectory (preferred)
      if (hasSubdir(dDir, "repositories") && hasFile(reposDir, /\.repository\.ts$/)) {
        checks.push({ ...severity(`${feat}: domain/repositories/I<Name>.repository.ts`, SEVERITY.INFO), pass: true });
        featScore += 2;
      } else if (hasFile(dDir, /^I[A-Z]/)) {
        checks.push({ ...severity(`${feat}: domain/I<Name>Repository.ts (plano — migrar a domain/repositories/)`, SEVERITY.WARNING), pass: false, fix: `Mover a ${feat}/domain/repositories/I<Name>.repository.ts` });
        featScore += 1;
      } else {
        checks.push({ ...severity(`${feat}: falta repository interface en domain/`, SEVERITY.WARNING), pass: false, fix: `Crear ${feat}/domain/repositories/I${feat.charAt(0).toUpperCase() + feat.slice(1)}.repository.ts` });
      }
    } else {
      checks.push({ ...severity(`${feat}: falta domain/`, SEVERITY.ERROR), pass: false, fix: `Crear ${feat}/domain/` });
    }

    if (hasSubdir(fDir, "application/use-cases")) {
      if (hasFile(join(fDir, "application/use-cases"), /\.ts$/)) {
        checks.push({ ...severity(`${feat}: application/use-cases/`, SEVERITY.INFO), pass: true });
        featScore += 3;
      } else {
        checks.push({ ...severity(`${feat}: application/use-cases/ vacío`, SEVERITY.WARNING), pass: false, fix: `Migrar casos de uso a ${feat}/application/use-cases/` });
      }
    } else {
      checks.push({ ...severity(`${feat}: falta application/use-cases/`, SEVERITY.ERROR), pass: false, fix: `Crear ${feat}/application/use-cases/` });
    }

    if (hasSubdir(fDir, "application/mappers")) {
      if (hasFile(join(fDir, "application/mappers"), /\.mapper\.ts$/)) {
        checks.push({ ...severity(`${feat}: application/mappers/`, SEVERITY.INFO), pass: true });
        featScore += 2;
      } else {
        checks.push({ ...severity(`${feat}: application/mappers/ sin mappers`, SEVERITY.SUGGESTION), pass: false, fix: `Migrar mapper a ${feat}/application/mappers/` });
      }
    }

    if (hasSubdir(fDir, "adapters/in/http")) {
      const httpDir = join(fDir, "adapters/in/http");
      if (hasSubdir(httpDir, "controllers") && hasFile(join(httpDir, "controllers"), /\.controller\.ts$/)) {
        checks.push({ ...severity(`${feat}: adapters/in/http/controllers/<Name>.controller.ts`, SEVERITY.INFO), pass: true });
        featScore += 3;
      } else if (hasFile(httpDir, /\.controller\.ts$/)) {
        checks.push({ ...severity(`${feat}: adapters/in/http/<Name>.controller.ts (legacy path)`, SEVERITY.WARNING), pass: true, fix: `Mover a ${feat}/adapters/in/http/controllers/` });
        featScore += 2;
      } else {
        checks.push({ ...severity(`${feat}: falta controller en adapters/in/http/controllers/`, SEVERITY.ERROR), pass: false, fix: `Crear controller en ${feat}/adapters/in/http/controllers/` });
      }
      if (hasSubdir(httpDir, "routes") && hasFile(join(httpDir, "routes"), /\.routes\.ts$/)) {
        checks.push({ ...severity(`${feat}: adapters/in/http/routes/<name>.routes.ts`, SEVERITY.INFO), pass: true });
        featScore += 2;
      } else if (hasFile(httpDir, /\.routes\.ts$/)) {
        checks.push({ ...severity(`${feat}: adapters/in/http/<name>.routes.ts (legacy path)`, SEVERITY.WARNING), pass: true, fix: `Mover a ${feat}/adapters/in/http/routes/` });
        featScore += 1;
      } else {
        checks.push({ ...severity(`${feat}: falta routes en adapters/in/http/routes/`, SEVERITY.WARNING), pass: false, fix: `Crear routes en ${feat}/adapters/in/http/routes/` });
      }
    } else {
      checks.push({ ...severity(`${feat}: falta adapters/in/http/`, SEVERITY.ERROR), pass: false, fix: `Crear ${feat}/adapters/in/http/` });
    }

    if (hasSubdir(fDir, "adapters/out/persistence")) {
      const pDir = join(fDir, "adapters/out/persistence");
      if (hasSubdir(pDir, "repositories") && hasFile(join(pDir, "repositories"), /\.repository\.ts$/)) {
        checks.push({ ...severity(`${feat}: adapters/out/persistence/repositories/<Name>.repository.ts`, SEVERITY.INFO), pass: true });
        featScore += 3;
      } else if (hasFile(pDir, /\.repository\.ts$/)) {
        checks.push({ ...severity(`${feat}: adapters/out/persistence/<Name>.repository.ts (legacy path)`, SEVERITY.WARNING), pass: true, fix: `Mover a ${feat}/adapters/out/persistence/repositories/` });
        featScore += 2;
      } else {
        checks.push({ ...severity(`${feat}: falta repository impl en persistence/repositories/`, SEVERITY.ERROR), pass: false, fix: `Migrar repository a ${feat}/adapters/out/persistence/repositories/` });
      }
      if (hasSubdir(pDir, "schemas") && hasFile(join(pDir, "schemas"), /\.schema\.ts$/)) {
        checks.push({ ...severity(`${feat}: adapters/out/persistence/schemas/<Name>.schema.ts`, SEVERITY.INFO), pass: true });
        featScore += 2;
      } else if (hasFile(pDir, /\.schema\.ts$/)) {
        checks.push({ ...severity(`${feat}: adapters/out/persistence/<Name>.schema.ts (legacy path)`, SEVERITY.WARNING), pass: true, fix: `Mover a ${feat}/adapters/out/persistence/schemas/` });
        featScore += 1;
      } else {
        checks.push({ ...severity(`${feat}: falta schema en persistence/schemas/`, SEVERITY.WARNING), pass: false, fix: `Migrar schema a ${feat}/adapters/out/persistence/schemas/` });
      }
    } else {
      checks.push({ ...severity(`${feat}: falta adapters/out/persistence/`, SEVERITY.ERROR), pass: false, fix: `Crear ${feat}/adapters/out/persistence/` });
    }

    score += Math.min(featScore, 20);
  }

  if (features.length === 0) {
    const legacy = detectLegacyFeatures();
    if (legacy.length > 0) {
      checks.push({ ...severity("Ningún feature migrado a src/features/", SEVERITY.ERROR), pass: false, fix: `Migrar: ${legacy.join(", ")}` });
    } else {
      checks.push({ ...severity("No se encontraron features", SEVERITY.INFO), pass: false, fix: "Crear primer feature en src/features/" });
    }
  }

  return { score: Math.min(score, 30), checks };
}

export function checkLayers(features, fileCache = null) {
  const checks = [];
  let score = 0;
  const readF = (f) => fileCache?.files.get(f) ?? read(f);
  const findF = (d, ext, dep) => findFilesCached(d, ext, dep, fileCache);

  if (features.length === 0) {
    checks.push({ ...severity("Sin features para analizar capas", SEVERITY.WARNING), pass: false, fix: "Migrar al menos un feature primero" });
    return { score: 0, checks };
  }

  for (const feat of features) {
    const fDir = join(FEATURES, feat);

    /* Domain layer */
    const domainFiles = findF(join(fDir, "domain"), ".ts", 3);
    let domainOk = true;
    for (const f of domainFiles) {
      const content = readF(f);
      if (!content) continue;
      const imports = parseImports(content, f);
      for (const imp of imports) {
        if (imp.source.startsWith("@/adapters") || imp.source.startsWith("../adapters") || imp.source.includes("adapters")) {
          checks.push({
            ...severity(`${feat}: domain importa de adapters`, SEVERITY.CRITICAL),
            pass: false,
            detail: `${relative(ROOT, f)}:${imp.line}`,
            fix: "Eliminar import de adapters en archivos de dominio",
          });
          domainOk = false;
          score -= 3;
        }
      }
    }
    if (domainOk && domainFiles.length > 0) {
      checks.push({ ...severity(`${feat}: domain/ sin imports prohibidos`, SEVERITY.INFO), pass: true });
      score += 3;
    }

    /* Application layer */
    const appFiles = findF(join(fDir, "application"), ".ts", 5);
    let appOk = true;
    for (const f of appFiles) {
      const content = readF(f);
      if (!content) continue;
      const imports = parseImports(content, f);
      for (const imp of imports) {
        if (imp.source.startsWith("@/adapters") || imp.source.includes("/adapters/") || imp.source.startsWith("@/setting")) {
          checks.push({
            ...severity(`${feat}: application importa de adapters/setting`, SEVERITY.ERROR),
            pass: false,
            detail: `${relative(ROOT, f)}:${imp.line}`,
            fix: "Reemplazar import directo por inyección de interfaz en el constructor",
          });
          appOk = false;
          score -= 3;
        }
      }
      if (content.includes("tsyringe") && content.includes("container.")) {
        checks.push({
          ...severity(`${feat}: use case usa container.resolve()`, SEVERITY.ERROR),
          pass: false,
          detail: relative(ROOT, f),
          fix: "Eliminar container.resolve() de casos de uso. Inyectar dependencias por constructor.",
        });
        appOk = false;
        score -= 2;
      }
    }
    if (appOk && appFiles.length > 0) {
      checks.push({ ...severity(`${feat}: application/ sin imports prohibidos`, SEVERITY.INFO), pass: true });
      score += 3;
    }

    /* Controller business logic */
    const ctrlDir = join(fDir, "adapters", "in", "http", "controllers");
    const ctrlFiles = isDir(ctrlDir) ? findF(ctrlDir, ".ts", 2) : findF(join(fDir, "adapters", "in", "http"), ".ts", 3);
    let ctrlLogicOk = ctrlFiles.filter((f) => !f.endsWith(".routes.ts")).length > 0;
    for (const f of ctrlFiles) {
      if (f.endsWith(".routes.ts")) continue;
      const content = readF(f);
      if (!content) continue;
      const logicMatches = content.match(LOGIC_KEYWORDS_RE);
      if (logicMatches && logicMatches.length > 3) {
        checks.push({
          ...severity(`${feat}: controller con lógica de negocio`, SEVERITY.ERROR),
          pass: false,
          detail: `${basename(f)} (${logicMatches.length} keywords)`,
          fix: "Extraer la lógica a un caso de uso e inyectarlo en el controller",
        });
        ctrlLogicOk = false;
        score -= 3;
      }
    }
    if (ctrlLogicOk && ctrlFiles.length > 0) {
      checks.push({ ...severity(`${feat}: controllers sin lógica de negocio`, SEVERITY.INFO), pass: true });
      score += 2;
    }
  }

  /* Cross-feature imports */
  if (features.length > 1) {
    let crossOk = true;
    for (const f of findF(FEATURES, ".ts", 6)) {
      const content = readF(f);
      if (!content) continue;
      const imports = parseImports(content, f);
      const fileFeature = f.split(`${FEATURES}/`)[1]?.split("/")[0];
      for (const imp of imports) {
        for (const o of features) {
          if (o === fileFeature) continue;
          if (imp.source.includes(`features/${o}/`) || imp.source.includes(`${o}/domain/`) || imp.source.includes(`${o}/application/`)) {
            checks.push({
              ...severity(`Import directo entre features`, SEVERITY.WARNING),
              pass: false,
              detail: `${relative(ROOT, f)} → ${imp.source}`,
              fix: `Inyectar interfaz en lugar de import directo`,
            });
            crossOk = false;
            score -= 2;
          }
        }
      }
    }
    if (crossOk) {
      checks.push({ ...severity("Sin imports directos entre features", SEVERITY.INFO), pass: true });
      score += 2;
    }
  }
  /* Direct BD access */
  if (features.length > 0) {
    const allAppFiles = findF(FEATURES, ".ts", 6);
    let directBdOk = true;
    for (const f of allAppFiles) {
      const rel = relative(ROOT, f);
      if (rel.includes("out/persistence") || rel.includes("Schema")) continue;
      const content = readF(f);
      if (!content) continue;
      BD_MODEL_RE.lastIndex = 0;
      const bdMatch = content.match(BD_MODEL_RE);
      if (bdMatch) {
        checks.push({
          ...severity(`Acceso directo a BD fuera de repository`, SEVERITY.ERROR),
          pass: false,
          detail: `${rel}: ${bdMatch.slice(0, 3).join(", ")}${bdMatch.length > 3 ? `... (+${bdMatch.length - 3})` : ""}`,
          fix: "Mover la operación de BD al repository correspondiente e inyectarlo",
        });
        directBdOk = false;
        score -= 3;
      }
    }
    if (directBdOk) {
      checks.push({ ...severity("Sin acceso directo a BD fuera de repositories", SEVERITY.INFO), pass: true });
      score += 2;
    }
  }

  return { score: Math.min(Math.max(score, 0), 25), checks };
}

/**
 * Checks para DI manual (sin decoradores): valida inyección por constructor,
 * ausencia de service locators e instanciación de colaboradores fuera del
 * composition root. No exige @injectable() ni @inject().
 */
function checkManualDI(features, fileCache, { strategy = "manual", codeUsesDecorators = false } = {}) {
  const checks = [];
  let score = 0;
  const readF = (f) => fileCache?.files.get(f) ?? read(f);
  const findF = (d, ext, dep) => findFilesCached(d, ext, dep, fileCache);

  if (features.length === 0) {
    checks.push({ ...severity("Sin features para analizar DI manual", SEVERITY.WARNING), pass: false });
    return { score: 0, mode: "manual", strategy, checks };
  }

  checks.push({
    ...severity(`DI manual (${strategy}): se validan constructores y composition root, no decoradores`, SEVERITY.INFO),
    pass: true,
  });
  score += 2;

  if (DECORATOR_DI_STRATEGIES.has(strategy) && !codeUsesDecorators) {
    checks.push({
      ...severity(`DI declarada como "${strategy}" pero sin decoradores en uso — validada como DI manual`, SEVERITY.INFO),
      pass: true,
    });
  }

  const allFeatureFiles = findF(FEATURES, ".ts", 6);
  const isCompositionRoot = (f) => {
    const name = basename(f);
    return name === "di.ts" || name === "di.js" || name === "service-provider.ts" ||
      name === "app.ts" || name.endsWith(".routes.ts") || name.endsWith("Schema.ts");
  };

  const locatorFiles = [];
  const newFiles = [];
  for (const f of allFeatureFiles) {
    if (isCompositionRoot(f)) continue;
    const content = readF(f);
    if (!content) continue;
    if (SERVICE_LOCATOR_RE.test(content)) locatorFiles.push(f);
    // Solo alertar si el `new` ocurre en un archivo con clases (los factories
    // del composition root no son clases y son legítimos en DI manual).
    if (content.includes("class ") && DIRECT_INSTANTIATION_RE.test(content)) newFiles.push(f);
  }

  if (locatorFiles.length === 0) {
    checks.push({ ...severity("DI manual: sin service locators (container.resolve) en features", SEVERITY.INFO), pass: true });
    score += 4;
  } else {
    for (const f of locatorFiles.slice(0, 5)) {
      checks.push({
        ...severity("DI manual: service locator en lógica de negocio", SEVERITY.ERROR),
        pass: false,
        detail: relative(ROOT, f),
        fix: "Inyectar la dependencia por constructor en lugar de resolverla con container.resolve()",
      });
      score -= 3;
    }
  }

  if (newFiles.length === 0) {
    checks.push({ ...severity("DI manual: colaboradores inyectados, no instanciados con new", SEVERITY.INFO), pass: true });
    score += 3;
  } else {
    for (const f of newFiles.slice(0, 5)) {
      checks.push({
        ...severity("DI manual: instanciación directa de colaborador (new) dentro de una clase", SEVERITY.WARNING),
        pass: false,
        detail: relative(ROOT, f),
        fix: "Recibir la dependencia por constructor y construirla en el composition root (di.ts / routes.ts)",
      });
      score -= 2;
    }
  }

  for (const feat of features) {
    const fDir = join(FEATURES, feat);

    const ucFiles = findF(join(fDir, "application/use-cases"), ".ts", 3);
    if (ucFiles.length > 0) {
      const ucInjected = ucFiles.some((f) => {
        const content = readF(f);
        return content && HAS_CTOR_DEPS_RE.test(content);
      });
      if (ucInjected) {
        checks.push({ ...severity(`${feat}: use cases con inyección por constructor`, SEVERITY.INFO), pass: true });
        score += 4;
      } else {
        checks.push({
          ...severity(`${feat}: use cases sin dependencias inyectadas por constructor`, SEVERITY.SUGGESTION),
          pass: false,
          fix: "Recibir dependencias como parámetros del constructor y construirlas en di.ts",
        });
      }
    }

    const ctrlDirInject = join(fDir, "adapters", "in", "http", "controllers");
    const ctrlFiles = (isDir(ctrlDirInject) ? findF(ctrlDirInject, ".ts", 2) : findF(join(fDir, "adapters", "in", "http"), ".ts", 3))
      .filter((f) => !f.endsWith(".routes.ts"));
    if (ctrlFiles.length > 0) {
      const ctrlInjected = ctrlFiles.some((f) => {
        const content = readF(f);
        return content && HAS_CTOR_DEPS_RE.test(content);
      });
      if (ctrlInjected) {
        checks.push({ ...severity(`${feat}: controllers con inyección por constructor`, SEVERITY.INFO), pass: true });
        score += 4;
      } else {
        checks.push({
          ...severity(`${feat}: controllers sin dependencias inyectadas por constructor`, SEVERITY.SUGGESTION),
          pass: false,
          fix: "Construir el controller con sus use cases como parámetros y crear la instancia en routes.ts",
        });
      }
    }

    const repoDir = join(fDir, "adapters", "out", "persistence", "repositories");
    const repoFiles = (isDir(repoDir) ? findF(repoDir, ".ts", 2) : findF(join(fDir, "adapters", "out", "persistence"), ".ts", 3))
      .filter((f) => !f.endsWith("Schema.ts"));
    if (repoFiles.length > 0) {
      const repoInjected = repoFiles.some((f) => {
        const content = readF(f);
        return content && HAS_CTOR_DEPS_RE.test(content);
      });
      if (repoInjected) {
        checks.push({ ...severity(`${feat}: repositories con dependencias inyectadas por constructor`, SEVERITY.INFO), pass: true });
        score += 3;
      }
    }

    const diPath = [join(fDir, "di.ts"), join(fDir, "di.js"), join(fDir, "service-provider.ts")].find(exists);
    if (diPath) {
      checks.push({ ...severity(`${feat}: composition root presente (${basename(diPath)})`, SEVERITY.INFO), pass: true });
      score += 2;
    } else if (ucFiles.length > 0 && (repoFiles.length > 0 || ctrlFiles.length > 0)) {
      checks.push({
        ...severity(`${feat}: sin composition root (di.ts)`, SEVERITY.SUGGESTION),
        pass: false,
        fix: `Crear src/features/${feat}/di.ts y construir ahí use cases, controllers y repositories`,
      });
    }
  }

  return { score: Math.min(Math.max(score, 0), 20), mode: "manual", strategy, checks };
}

function checkDecoratorDI(features, fileCache, strategy) {
  const checks = [];
  let score = 0;
  const readF = (f) => fileCache?.files.get(f) ?? read(f);
  const findF = (d, ext, dep) => findFilesCached(d, ext, dep, fileCache);

  if (features.length === 0) {
    checks.push({ ...severity("Sin features para analizar decoradores", SEVERITY.WARNING), pass: false });
    return { score: 0, mode: "decorators", strategy, checks };
  }

  const decoratorName = strategy === "framework" ? "@Injectable()" : "@injectable()";

  for (const feat of features) {
    const fDir = join(FEATURES, feat);

    const ucFiles = findF(join(fDir, "application/use-cases"), ".ts", 3);
    let ucOk = true;
    for (const f of ucFiles) {
      const content = readF(f);
      if (!content) continue;
      if (!hasDecorator(content, CLASS_DECORATOR_RE) && (content.includes("class ") && content.includes("constructor("))) {
        checks.push({ ...severity(`${feat}: falta ${decoratorName} en ${basename(f)}`, SEVERITY.WARNING), pass: false, fix: `Agregar ${decoratorName} a ${basename(f, ".ts")}` });
        ucOk = false;
        score -= 2;
      }
      if (strategy !== "framework" && content.includes("constructor(") && content.includes("@inject") === false && content.includes("private readonly")) {
        checks.push({ ...severity(`${feat}: falta @inject() en constructor de ${basename(f)}`, SEVERITY.WARNING), pass: false, fix: "Reemplazar parámetros manuales por @inject(Token)" });
        ucOk = false;
        score -= 1;
      }
    }
    if (ucOk && ucFiles.length > 0) {
      checks.push({ ...severity(`${feat}: use cases con ${decoratorName}`, SEVERITY.INFO), pass: true });
      score += 4;
    }

    const ctrlDirInject = join(fDir, "adapters", "in", "http", "controllers");
    const ctrlFiles = isDir(ctrlDirInject) ? findF(ctrlDirInject, ".ts", 2) : findF(join(fDir, "adapters", "in", "http"), ".ts", 3);
    let ctrlOk = true;
    for (const f of ctrlFiles) {
      if (f.endsWith(".routes.ts")) continue;
      const content = readF(f);
      if (!content) continue;
      if (!hasDecorator(content, CLASS_DECORATOR_RE) && content.includes("class ")) {
        checks.push({ ...severity(`${feat}: falta ${decoratorName} en ${basename(f)}`, SEVERITY.WARNING), pass: false, fix: `Agregar ${decoratorName} al controller ${basename(f, ".ts")}` });
        ctrlOk = false;
        score -= 3;
      }
    }
    if (ctrlOk && ctrlFiles.length > 0) {
      checks.push({ ...severity(`${feat}: controllers con ${decoratorName}`, SEVERITY.INFO), pass: true });
      score += 4;
    }

    const repoDir = join(fDir, "adapters", "out", "persistence", "repositories");
    const repoFiles = isDir(repoDir) ? findF(repoDir, ".ts", 2) : findF(join(fDir, "adapters", "out", "persistence"), ".ts", 3);
    let repoOk = true;
    for (const f of repoFiles) {
      if (f.endsWith("Schema.ts")) continue;
      const content = readF(f);
      if (!content) continue;
      if (!hasDecorator(content, CLASS_DECORATOR_RE) && content.includes("class ") && content.includes("implements ")) {
        checks.push({ ...severity(`${feat}: falta ${decoratorName} en ${basename(f)}`, SEVERITY.WARNING), pass: false, fix: `Agregar ${decoratorName} al repository ${basename(f, ".ts")}` });
        repoOk = false;
        score -= 2;
      }
    }
    if (repoOk && repoFiles.length > 0) {
      checks.push({ ...severity(`${feat}: repositories con ${decoratorName}`, SEVERITY.INFO), pass: true });
      score += 3;
    }
  }

  const allFeatureFiles = findF(FEATURES, ".ts", 6);
  const DI_LIB_RE = /from\s+["'](?:tsyringe|typedi|@nestjs\/common)["']/;
  let hasDiLib = false;
  for (const f of allFeatureFiles) {
    const content = readF(f);
    if (content && DI_LIB_RE.test(content)) { hasDiLib = true; break; }
  }
  if (hasDiLib) {
    checks.push({ ...severity("librería DI importada en features", SEVERITY.INFO), pass: true });
    score += 2;
  }

  if (strategy !== "framework") {
    let injectUsageOk = true;
    for (const f of allFeatureFiles) {
      const content = readF(f);
      if (!content) continue;
      const injects = content.match(INJECT_RE);
      if (injects) {
        for (const inj of injects) {
          if (inj.includes("'") || inj.includes('"')) {
            checks.push({ ...severity(`@inject con string token`, SEVERITY.SUGGESTION), pass: false, detail: `${relative(ROOT, f)}: ${inj.trim()}`, fix: "Usar tokens de clase en lugar de strings" });
            injectUsageOk = false;
            score -= 1;
          }
        }
      }
    }
    if (injectUsageOk) {
      checks.push({ ...severity("@inject() usa tokens de clase (no strings)", SEVERITY.INFO), pass: true });
      score += 3;
    }
  }

  return { score: Math.min(Math.max(score, 0), 20), mode: "decorators", strategy, checks };
}

export function checkDecorators(features, fileCache = null, ctx = null) {
  const readF = (f) => fileCache?.files.get(f) ?? read(f);
  const findF = (d, ext, dep) => findFilesCached(d, ext, dep, fileCache);
  const strategy = resolveDIStrategy(ctx);
  const allFeatureFiles = findF(FEATURES, ".ts", 6);
  const codeUsesDecorators = usesDecoratorDI(allFeatureFiles, readF);

  // DI manual/awilix nunca exige decoradores. Si el código no usa ningún
  // decorador (aunque haya una librería DI en package.json), se valida como manual.
  const manualMode = strategy === "manual" || strategy === "awilix" ||
    (!codeUsesDecorators && strategy !== "framework");

  return manualMode
    ? checkManualDI(features, fileCache, { strategy, codeUsesDecorators })
    : checkDecoratorDI(features, fileCache, strategy);
}

export function checkGraph(graph) {
  const checks = [];
  let score = 20; /* base */
  const allIgnores = loadAllInlineIgnores(join(ROOT, "src"));

  if (!graph || graph.nodes.length === 0) {
    checks.push({
      ...severity("Grafo arquitectónico vacío — no hay nodos detectados", SEVERITY.WARNING),
      pass: false,
      fix: "Crear src/features/ con al menos un feature",
    });
    return { score: 0, checks };
  }

  checks.push({
    ...severity(`Grafo arquitectónico: ${graph.stats.totalNodes} nodos, ${graph.stats.totalEdges} edges`, SEVERITY.INFO),
    pass: true,
  });

  for (const v of graph.violations) {
    const sev = v.severity === "CRITICAL" ? SEVERITY.CRITICAL
      : v.severity === "ERROR" ? SEVERITY.ERROR
      : SEVERITY.WARNING;

    const penalty = v.severity === "CRITICAL" ? -5
      : v.severity === "ERROR" ? -3
      : -1;

    const check = {
      severity: sev,
      label: `[${v.rule}] ${v.description}`,
      pass: false,
      detail: `${v.file}:${v.line || 0} → ${v.from} → ${v.to}${v.file ? ` (${v.file})` : ""}`,
      fix: v.rule === "R1" ? "Feature no debe importar infraestructura directamente. Extraer interfaz al dominio y usar adapter en infra."
        : v.rule === "R2" ? "Platform no debe depender de features. Extraer la interfaz a shared/ o mover la lógica."
        : v.rule === "R3" ? "Shared no debe importar de features. Shared debe ser puro, sin dependencias de negocio."
        : v.rule === "R4" ? "Shared no debe importar infraestructura. Shared debe ser puro, sin dependencias técnicas."
        : v.rule === "R5" ? "Domain no puede importar infraestructura. El dominio debe estar aislado de la infra."
        : v.rule === "R6" ? "Domain no debe importar platform. Inyectar dependencias de platform como interfaces."
        : v.rule === "R7" ? "Infra no debe importar features. Si infra necesita datos del feature, crear un adapter."
        : v.rule === "R8" ? "Features no deben importarse directamente. Extraer interfaz compartida a shared/contracts/."
        : v.rule === "R9" ? "Ciclo de dependencias detectado. Extraer interfaz compartida a shared/ y romper el ciclo."
        : v.rule === "R14" ? "Shared no debe importar domain de features. Crear contratos compartidos en shared/contracts/."
        : "Revisar la dirección de la dependencia",
    };

    if (isIgnored(check, allIgnores)) continue;
    checks.push(check);
    score += penalty;
  }

  if (graph.stats.hasCycles) {
    checks.push({
      ...severity("Ciclo de dependencias detectado entre features", SEVERITY.ERROR),
      pass: false,
      fix: "Extraer interfaz compartida a shared/ y romper el ciclo",
    });
    score -= 3;
  }

  if (graph.stats.health === "healthy") {
    checks.push({
      ...severity("Grafo arquitectónico saludable — sin violaciones", SEVERITY.INFO),
      pass: true,
    });
  }

  return { score: Math.max(score, 0), checks };
}

export function checkOwnership(ctx) {
  const checks = [];
  let score = 0;
  const report = ctx.ownership || buildOwnershipReport();

  if (report.health === "healthy") {
    checks.push({ ...severity("Ownership saludable — sin huérfanos ni duplicados", SEVERITY.INFO), pass: true });
    score += 8;
  } else if (report.health === "degraded") {
    checks.push({ ...severity("Ownership degradado — hay componentes huérfanos o duplicados", SEVERITY.WARNING), pass: false, fix: "Revisar el reporte de ownership y mover componentes a su capa correcta" });
    score += 4;
  } else {
    checks.push({ ...severity("Ownership crítico — múltiples problemas de organización", SEVERITY.ERROR), pass: false, fix: "Ejecutar node .opencode/skills/forge/scripts/armorer.mjs para diagnóstico completo" });
  }

  if (report.orphans.length === 0) {
    checks.push({ ...severity("Sin componentes huérfanos", SEVERITY.INFO), pass: true });
    score += 3;
  } else {
    checks.push({ ...severity(`${report.orphans.length} componente(s) huérfano(s)`, SEVERITY.WARNING), pass: false, detail: report.orphans.map(o => o.path).join(", "), fix: "Mover cada componente a platform/, shared/, infra/ o features/" });
  }

  if (report.duplicates.length === 0) {
    checks.push({ ...severity("Sin componentes duplicados entre capas", SEVERITY.INFO), pass: true });
    score += 3;
  } else {
    checks.push({ ...severity(`${report.duplicates.length} componente(s) duplicado(s)`, SEVERITY.WARNING), pass: false, detail: report.duplicates.map(d => `${d.name} en [${d.layers.join(", ")}]`).join("; "), fix: "Unificar el componente en una sola capa" });
  }

  if (report.misplaced.length === 0) {
    checks.push({ ...severity("Sin componentes mal ubicados", SEVERITY.INFO), pass: true });
    score += 3;
  } else {
    checks.push({ ...severity(`${report.misplaced.length} componente(s) mal ubicado(s)`, SEVERITY.WARNING), pass: false, detail: report.misplaced.slice(0, 3).map(m => m.file).join(", "), fix: "Revisar sugerencias de reubicación en armorer" });
  }

  if (report.hasPlatform) {
    checks.push({ ...severity("Platform layer presente", SEVERITY.INFO), pass: true });
    score += 3;
  } else {
    checks.push({ ...severity("Platform layer ausente", SEVERITY.SUGGESTION), pass: false, fix: "Considerar crear src/platform/ con los componentes técnicos globales" });
  }

  return { score: Math.min(score, 20), checks };
}

export function checkPlatform(ctx) {
  const checks = [];
  let score = 0;

  if (!ctx.platform || !ctx.platform.exists) {
    checks.push({ ...severity("Platform layer no existe", SEVERITY.WARNING), pass: false, fix: "Crear src/platform/ con los componentes base del sistema" });
    return { score: 0, checks };
  }

  checks.push({ ...severity("Platform layer existe", SEVERITY.INFO), pass: true });
  score += 2;

  const expected = ["config", "database", "http", "server", "logger", "di"];
  const found = new Set((ctx.platform.components || []).map(c => c.replace(/\.(ts|js)$/, "")));

  for (const comp of expected) {
    if (found.has(comp)) {
      checks.push({ ...severity(`platform/${comp}/ existe`, SEVERITY.INFO), pass: true });
      score += 2;
    } else {
      const isCritical = comp === "config" || comp === "server";
      checks.push({
        ...severity(`platform/${comp}/ no existe`, isCritical ? SEVERITY.WARNING : SEVERITY.SUGGESTION),
        pass: false,
        fix: `Crear src/platform/${comp}/`,
      });
    }
  }

  return { score: Math.min(score, 14), checks };
}

/* ── R13: Domain logic in platform ── */

export function checkPlatformForDomain(ctx, fileCache = null) {
  const checks = [];
  let score = 0;
  const readF = (f) => fileCache?.files.get(f) ?? read(f);
  const findF = (d, ext, dep) => findFilesCached(d, ext, dep, fileCache);

  if (!ctx.platform || !ctx.platform.exists) {
    checks.push({ ...severity("Platform no existe — no hay domain artifacts que verificar", SEVERITY.INFO), pass: true });
    return { score, checks };
  }

  const DOMAIN_PATTERNS = /\.(entity|uc|mapper|port|repository)\.(ts|js)$/i;
  const DOMAIN_KEYWORDS = /\b(entity|useCase|use_case|valueObject|domainService|domain_event|dto)\b/i;
  const LOGIC_KEYWORDS = /\b(if|for|while|switch|catch|throw|return)\s*\(/g;

  const platformDir = join(ROOT, "src", "platform");
  if (!isDir(platformDir)) return { score: score, checks };

  const allPlatformFiles = findF(platformDir, ".ts", 6).concat(findF(platformDir, ".js", 6));
  let violations = 0;

  for (const f of allPlatformFiles) {
    const relPath = relative(ROOT, f);
    const basenamePath = basename(f);

    // Check 1: File naming suggests domain artifact
    if (DOMAIN_PATTERNS.test(basenamePath)) {
      checks.push({
        ...severity(`[R13] Platform contiene artefacto de dominio: ${basenamePath}`, SEVERITY.CRITICAL),
        pass: false,
        detail: relPath,
        fix: "Mover a src/features/<name>/domain/ o application/. Platform no debe tener lógica de negocio.",
      });
      violations++;
      score -= 3;
      continue;
    }

    // Check 2: Content references domain concepts
    const content = readF(f);
    if (!content) continue;

    if (DOMAIN_KEYWORDS.test(content)) {
      checks.push({
        ...severity(`[R13] Platform contiene terminología de dominio en ${basenamePath}`, SEVERITY.WARNING),
        pass: false,
        detail: relPath,
        fix: "Si contiene lógica de negocio, mover a features/. Si es naming accidental, renombrar.",
      });
      violations++;
      score -= 2;
    }
  }

  if (violations === 0 && allPlatformFiles.length > 0) {
    checks.push({ ...severity("Platform sin lógica de dominio", SEVERITY.INFO), pass: true });
    score = 10;
  }

  return { score: Math.max(score, 0), checks };
}

export function checkDependencies(ctx, fileCache = null) {
  const checks = [];
  let score = 0;
  const graph = ctx.graph || getGraph();

  if (!graph || graph.nodes.length === 0) {
    checks.push({ ...severity("No hay nodos en el grafo para analizar dependencias", SEVERITY.WARNING), pass: false });
    return { score: 0, checks };
  }

  const allowedCount = graph.edges.filter(e => e.type !== "violates").length;
  const totalCount = graph.edges.length;
  const health = totalCount > 0 ? Math.round((allowedCount / totalCount) * 100) : 100;

  checks.push({ ...severity(`Dependency Health: ${health}% (${allowedCount}/${totalCount} edges válidos)`, SEVERITY.INFO), pass: true });
  score += 4;

  const allIgnores = loadAllInlineIgnores(join(ROOT, "src"));
  const activeViolations = (graph.violations || []).filter(v => {
    const check = {
      severity: v.severity,
      label: `[${v.rule}] ${v.description}`,
      pass: false,
      detail: `${v.file}:${v.line || 0} → ${v.from} → ${v.to}`
    };
    return !isIgnored(check, allIgnores);
  });
  const activeCritical = activeViolations.filter(v => v.severity === "CRITICAL").length;
  const activeError = activeViolations.filter(v => v.severity === "ERROR").length;

  if (activeCritical === 0) {
    checks.push({ ...severity("Sin violaciones CRITICAL en dependencias", SEVERITY.INFO), pass: true });
    score += 4;
  } else {
    checks.push({ ...severity(`${activeCritical} violación(es) CRITICAL`, SEVERITY.CRITICAL), pass: false, fix: "Corregir violaciones de reglas R1-R5, R13, R14" });
  }

  if (activeError === 0) {
    checks.push({ ...severity("Sin violaciones ERROR en dependencias", SEVERITY.INFO), pass: true });
    score += 4;
  } else {
    checks.push({ ...severity(`${activeError} violación(es) ERROR`, SEVERITY.ERROR), pass: false, fix: "Corregir violaciones de reglas R6-R9" });
  }

  if (graph.stats.riskScore === 0) {
    checks.push({ ...severity("Risk Score 0 — sin riesgo estructural", SEVERITY.INFO), pass: true });
    score += 3;
  } else {
    checks.push({ ...severity(`Risk Score: ${graph.stats.riskScore}/100`, graph.stats.riskScore > 30 ? SEVERITY.ERROR : SEVERITY.WARNING), pass: false, fix: "Reducir violaciones arquitectónicas para bajar el risk score" });
  }

  return { score: Math.min(score, 15), checks };
}

// ── Custom rules (B2) ──

const CUSTOM_RULES_PATH = join(ROOT, ".forge", "rules.json");

export function loadCustomRules() {
  try {
    const raw = readFileSync(CUSTOM_RULES_PATH, "utf-8");
    return JSON.parse(raw);
  } catch {
    return [];
  }
}

export function checkCustomRules(features, fileCache = null) {
  const rules = loadCustomRules();
  const checks = [];
  let score = 0;
  const readF = (f) => fileCache?.files.get(f) ?? read(f);
  const findF = (d, ext, dep) => findFilesCached(d, ext, dep, fileCache);

  if (rules.length === 0) {
    checks.push({ severity: SEVERITY.INFO, label: "Reglas custom: vacío (usa .forge/rules.json)", pass: true });
    score += 5;
    return { score, checks };
  }

  let totalPatterns = 0;
  let violations = 0;

  for (const rule of rules) {
    if (!rule.id || !rule.pattern) continue;
    totalPatterns++;

    let fileRe = null;
    let contentRe = null;
    try {
      if (rule.files) fileRe = new RegExp(rule.files);
      contentRe = new RegExp(rule.pattern);
    } catch {
      checks.push({ severity: SEVERITY.ERROR, label: `Regla custom ${rule.id}: patrón inválido`, pass: false });
      continue;
    }

    const featureFiles = [];
    for (const feat of features) {
      const featDir = join(FEATURES, feat);
      if (isDir(featDir)) featureFiles.push(...findF(featDir));
    }
    const targetFiles = featureFiles.length > 0 ? featureFiles : findF(SRC);
    for (const f of targetFiles) {
      if (fileRe && !fileRe.test(f)) continue;
      const content = readF(f);
      if (!content) continue;

      contentRe.lastIndex = 0;
      let match;
      while ((match = contentRe.exec(content)) !== null) {
        violations++;
        const line = content.slice(0, match.index).split("\n").length;
        checks.push({
          severity: rule.severity || SEVERITY.ERROR,
          label: `[${rule.id}] ${rule.message || "Violación de regla custom"} en ${relative(ROOT, f)}:${line}`,
          pass: false,
          detail: `Match: "${match[0].slice(0, 80)}"`,
          fix: rule.fix || null,
        });
      }
    }
  }

  if (totalPatterns > 0 && violations === 0) {
    checks.push({ severity: SEVERITY.INFO, label: `Reglas custom: ${totalPatterns} patrón(es) activo(s), 0 violaciones`, pass: true });
    score += 5;
  } else if (totalPatterns > 0) {
    checks.push({ severity: SEVERITY.WARNING, label: `Reglas custom: ${totalPatterns} patrón(es), ${violations} violación(es)`, pass: violations === 0 });
  }

  return { score, checks };
}

export function checkNaming(projectRoot = ROOT, fileCache = null) {
  const checks = [];
  let score = 10;
  const findF = (d, ext, dep) => findFilesCached(d, ext, dep, fileCache);

  const violations = detectNamingViolations(projectRoot);

  if (violations.length === 0) {
    if (findF(join(projectRoot, "src"), ".ts", 4).length === 0) {
      checks.push({ ...severity("Sin archivos .ts para verificar naming", SEVERITY.INFO), pass: true });
      return { score: 0, checks };
    }
    checks.push({ ...severity("Naming conventions: sin violaciones", SEVERITY.INFO), pass: true });
    return { score, checks };
  }

  checks.push({
    ...severity(`${violations.length} violacion(es) de naming conventions`, SEVERITY.WARNING),
    pass: false,
    fix: "Ejecutar `node .opencode/skills/forge/scripts/rename.mjs --all` o `forge reforge <filename>` para corregir",
  });

  for (const v of violations) {
    checks.push({
      ...severity(`Naming: ${relative(ROOT, v.current)}`, SEVERITY.SUGGESTION),
      pass: false,
      detail: `→ ${relative(ROOT, v.expected)}`,
      fix: v.rule,
    });
    score -= 1;
  }

  return { score: Math.max(score, 0), checks };
}

export function checkImportConventions(features, fileCache = null) {
  const checks = [];
  let score = 20;
  const readF = (f) => fileCache?.files.get(f) ?? read(f);
  const findF = (d, ext, dep) => findFilesCached(d, ext, dep, fileCache);

  if (features.length === 0) {
    checks.push({ ...severity("Sin features para verificar import conventions", SEVERITY.INFO), pass: true });
    return { score: 0, checks };
  }

  const allFeatureFiles = findF(FEATURES, ".ts", 6).concat(findF(FEATURES, ".js", 6));
  const allPlatformFiles = isDir(join(SRC, "platform")) ? findF(join(SRC, "platform"), ".ts", 6) : [];
  const files = [...allFeatureFiles, ...allPlatformFiles];

  let r10Violations = 0; // Bare specifiers
  let r11Violations = 0; // Missing .js extension
  let r12Violations = 0; // bootstrap.di.js imports

  for (const f of files) {
    const content = readF(f);
    if (!content) continue;
    const imports = parseImportsWithLines(content, f);

    for (const imp of imports) {
      const src = imp.source;

      // R10: Bare specifier — import from "domain/..." (no ./ ../ @/ prefix)
      if (
        !src.startsWith("./") &&
        !src.startsWith("../") &&
        !src.startsWith("@/") &&
        !src.startsWith("/") &&
        src.includes("/") &&
        !src.startsWith("tsyringe") &&
        !src.startsWith("reflect-metadata") &&
        !src.startsWith("express") &&
        !src.startsWith("node:") &&
        !src.startsWith("mongoose") &&
        !src.startsWith("prisma") &&
        src !== "tsyringe" &&
        !src.includes("node_modules")
      ) {
        r10Violations++;
        checks.push({
          severity: SEVERITY.ERROR,
          label: `[R10] Bare specifier en import local — debe usar ./ o @/`,
          pass: false,
          detail: `${relative(ROOT, f)}:${imp.line} → "${src}"`,
          fix: `Reemplazar "${src}" por "./${src}.js" (relativo) o "@/shared/${src.split("/").pop()}" (alias)`,
        });
        score -= 2;
      }

      // R11: Import con extensión .ts en vez de .js
      if (src.endsWith(".ts") && !src.endsWith(".d.ts")) {
        r11Violations++;
        checks.push({
          severity: SEVERITY.ERROR,
          label: `[R11] Import con extensión .ts — debe usar .js`,
          pass: false,
          detail: `${relative(ROOT, f)}:${imp.line} → "${src}"`,
          fix: src.replace(/\.ts$/, ".js"),
        });
        score -= 2;
      }

      // R12: Import desde bootstrap.di.js
      if (src.includes("bootstrap.di")) {
        r12Violations++;
        checks.push({
          severity: SEVERITY.ERROR,
          label: `[R12] Import desde bootstrap.di.js — no existe en arquitectura actual`,
          pass: false,
          detail: `${relative(ROOT, f)}:${imp.line} → "${src}"`,
          fix: `Reemplazar por "./di.js" (feature di.ts — fuente única de registro)`,
        });
        score -= 3;
      }
    }

    // R12b: registerSingleton con model() (Mongoose)
    if (content.includes("registerSingleton") && content.includes("model(")) {
      checks.push({
        severity: SEVERITY.WARNING,
        label: `[R12] registerSingleton usado con model() — debe usar register({ useValue })`,
        pass: false,
        detail: relative(ROOT, f),
        fix: 'Reemplazar container.registerSingleton(...) por container.register(..., { useValue: ... as any })',
      });
      score -= 2;
    }
  }

  if (r10Violations === 0 && files.length > 0) {
    checks.push({ ...severity("[R10] Sin bare specifiers en imports", SEVERITY.INFO), pass: true });
    score += 2;
  }
  if (r11Violations === 0 && files.length > 0) {
    checks.push({ ...severity("[R11] Sin imports con extensión .ts", SEVERITY.INFO), pass: true });
    score += 2;
  }
  if (r12Violations === 0 && files.length > 0) {
    checks.push({ ...severity("[R12] Sin imports a bootstrap.di.js", SEVERITY.INFO), pass: true });
    score += 2;
  }

  return { score: Math.min(Math.max(score, 0), 20), checks };
}

export function allChecks(features, graph, ctx) {
  const g = graph || getGraph();
  const c = ctx || {};
  const fileCache = buildFileCache();
  return {
    structure: checkStructure(features, fileCache),
    layers: checkLayers(features, fileCache),
    decorators: checkDecorators(features, fileCache, c),
    ownership: checkOwnership(c),
    platform: checkPlatform(c),
    platformDomain: checkPlatformForDomain(c, fileCache),
    dependencies: checkDependencies(c, fileCache),
    graph: checkGraph(g),
    customRules: checkCustomRules(features, fileCache),
    naming: checkNaming(ROOT, fileCache),
    importConventions: checkImportConventions(features, fileCache),
  };
}

// ── Auto-Fix ──

/**
 * Apply auto-fixes for non-CRITICAL violations.
 * Returns { fixed: number, skipped: number, details: string[] }
 */
export function applyFixes(checks, projectRoot = ROOT) {
  let fixed = 0;
  let skipped = 0;
  const details = [];
  const SRC = join(projectRoot, "src");

  for (const check of checks) {
    if (check.pass) continue;
    if (check.severity === "CRITICAL") {
      skipped++;
      continue;
    }

    // Fix missing @injectable()
    if (check.fix?.startsWith("Agregar @injectable()") && check.detail) {
      const filePath = check.detail.includes(":")
        ? join(projectRoot, check.detail.split(":")[0])
        : null;
      if (filePath && existsSync(filePath)) {
        const content = readFileSync(filePath, "utf-8");
        const className = check.detail.replace(/.*\//, "").replace(/\.[jt]s/, "");
        const newContent = content.replace(
          /(export\s+class\s+\w+)/,
          "@injectable()\n$1"
        );
        if (newContent !== content) {
          writeFileSync(filePath, newContent);
          fixed++;
          details.push(`  ${GREEN}✔${RESET} ${relative(projectRoot, filePath)}: agregado @injectable()`);
        }
      }
    }

    // Fix missing experimentalDecorators
    if (check.fix?.includes('"experimentalDecorators"')) {
      const tsconfigPath = join(projectRoot, "tsconfig.json");
      if (existsSync(tsconfigPath)) {
        try {
          const content = readFileSync(tsconfigPath, "utf-8");
          const json = JSON.parse(content);
          json.compilerOptions = json.compilerOptions || {};
          json.compilerOptions.experimentalDecorators = true;
          json.compilerOptions.emitDecoratorMetadata = true;
          writeFileSync(tsconfigPath, JSON.stringify(json, null, 2) + "\n");
          fixed++;
          details.push(`  ${GREEN}✔${RESET} tsconfig.json: agregado experimentalDecorators / emitDecoratorMetadata`);
        } catch {}
      }
    }

    // Fix naming violations
    if (check.label.includes("Naming:") && check.detail?.includes("→")) {
      const current = join(projectRoot, check.detail.split(" →")[0].trim());
      const expected = join(projectRoot, check.detail.split("→ ")[1].trim());
      if (existsSync(current) && !existsSync(expected)) {
        try {
          const dir = join(expected, "..");
          mkdirSync(dir, { recursive: true });
          renameSync(current, expected);
          fixed++;
          details.push(`  ${GREEN}✔${RESET} Renombrado: ${relative(projectRoot, current)} → ${relative(projectRoot, expected)}`);
        } catch (e) {
          skipped++;
          details.push(`  ${YELLOW}⚠${RESET} No se pudo renombrar: ${e.message}`);
        }
      }
    }

    // Fix container.resolve()
    if (check.fix?.includes("container.resolve") && check.detail) {
      const filePath = join(projectRoot, check.detail);
      if (existsSync(filePath)) {
        const content = readFileSync(filePath, "utf-8");
        const newContent = content
          .replace(/container\.resolve\([^)]+\)/g, "/* DI: injected via constructor */ null")
          .replace(/import.*container.*from.*tsyringe.*/g, "// container resolve removed");
        if (newContent !== content) {
          writeFileSync(filePath, newContent);
          fixed++;
          details.push(`  ${GREEN}✔${RESET} ${relative(projectRoot, filePath)}: container.resolve() reemplazado`);
        }
      }
    }

    // Fix R11: .ts → .js in import path
    if (check.label?.includes("[R11]") && check.fix && check.detail) {
      const filePath = join(projectRoot, check.detail.split(":")[0]);
      if (existsSync(filePath)) {
        const content = readFileSync(filePath, "utf-8");
        const newContent = content.replace(
          /(from\s+['"])([^'"]+)\.ts(['"])/g,
          (match, prefix, path, suffix) => {
            if (path.endsWith(".d")) return match;
            return `${prefix}${path}.js${suffix}`;
          }
        );
        if (newContent !== content) {
          writeFileSync(filePath, newContent);
          fixed++;
          details.push(`  ${GREEN}✔${RESET} ${relative(projectRoot, filePath)}: extensión .ts → .js en imports`);
        }
      }
    }

    // Fix missing reflect-metadata import
    if (check.fix?.includes('import "reflect-metadata"') && check.detail) {
      const filePath = join(projectRoot, check.detail);
      if (existsSync(filePath)) {
        const content = readFileSync(filePath, "utf-8");
        if (!content.includes('import "reflect-metadata"')) {
          writeFileSync(filePath, 'import "reflect-metadata";\n' + content);
          fixed++;
          details.push(`  ${GREEN}✔${RESET} ${relative(projectRoot, filePath)}: agregado import reflect-metadata`);
        }
      }
    }
  }

  return { fixed, skipped, details };
}

/**
 * autoFixLoop — Iterative auto-fix: fix → re-detect → fix → ... until stable.
 * Returns { totalFixed, iterations, remaining } where remaining is the filtered
 * violations list from the last iteration.
 */
async function autoFixLoop(initialFiltered, maxIterations = 10) {
  let totalFixed = 0;
  let filtered = initialFiltered;
  let iteration = 0;

  for (; iteration < maxIterations; iteration++) {
    const result = applyFixes(filtered);
    if (result.fixed === 0) break;

    totalFixed += result.fixed;

    // Re-detect after fixes
    const { buildContext } = await import("./context.mjs");
    const ctx = await buildContext();
    const features = detectFeaturesOnSrc();
    const graph = ctx.graph || getGraph();
    const results = allChecks(features, graph, ctx);

    let all = [];
    for (const [, cat] of Object.entries(results)) {
      all = all.concat(cat.checks);
    }

    const allIgnores = loadAllInlineIgnores(join(ROOT, "src"));
    filtered = all.filter(c => {
      if (c.pass) return true;
      if (isIgnored(c, allIgnores)) return false;
      return true;
    });
  }

  return { totalFixed, iterations: iteration, remaining: filtered };
}

/* ── CLI ── */
async function main() {
  const args = process.argv.slice(2);
  const filterType = args.includes("--type") ? args[args.indexOf("--type") + 1] : null;
  const filterSeverity = args.includes("--severity") ? args[args.indexOf("--severity") + 1] : null;
  const format = args.includes("--json") ? "json" : "text";
  const doFix = args.includes("--fix");
  const doAuto = args.includes("--auto");
  const showIgnores = args.includes("--show-ignores");

  const { buildContext } = await import("./context.mjs");
  const ctx = await buildContext();
  const features = detectFeaturesOnSrc();
  const graph = ctx.graph || getGraph();
  const results = allChecks(features, graph, ctx);

  // Load inline ignores
  const allIgnores = loadAllInlineIgnores(join(ROOT, "src"));

  let all = [];
  for (const [, cat] of Object.entries(results)) {
    all = all.concat(cat.checks);
  }

  // Filter out ignored violations
  let filtered = all.filter(c => {
    if (c.pass) return true;
    if (isIgnored(c, allIgnores)) return false;
    return true;
  });

  if (filterSeverity) filtered = filtered.filter((c) => c.severity === filterSeverity);

  if (doFix) {
    const result = applyFixes(filtered);
    console.log(`\n${BOLD}Auto-Fix${RESET}`);
    if (result.fixed > 0) {
      result.details.forEach(d => console.log(d));
      console.log(`\n${GREEN}✔${RESET} ${result.fixed} violación(es) corregidas automáticamente`);
    } else {
      console.log(` ${GRAY}No se encontraron violaciones auto-corregibles${RESET}`);
    }
    if (result.skipped > 0) {
      console.log(` ${YELLOW}⚠${RESET} ${result.skipped} violación(es) CRITICAL no se auto-corrigieron (requieren intervención manual)`);
    }
    console.log();
    return;
  }

  if (doAuto) {
    const result = await autoFixLoop(filtered);
    console.log(`\n${BOLD}Auto-Fix Iterativo${RESET}`);
    console.log(` ${GREEN}✔${RESET} ${result.totalFixed} violación(es) corregidas en ${result.iterations} iteración(es)`);
    console.log();

    const remaining = result.remaining.filter(c => !c.pass);
    if (remaining.length === 0) {
      console.log(` ${GREEN}✔${RESET} No quedan violaciones.`);
      return;
    }

    const critical = remaining.filter(c => c.severity === "CRITICAL").length;
    const errors = remaining.filter(c => c.severity === "ERROR").length;
    const warnings = remaining.filter(c => c.severity === "WARNING").length;
    console.log(` ${YELLOW}⚠${RESET} Quedan ${remaining.length} violación(es) sin corregir (${critical} CRITICAL, ${errors} ERROR, ${warnings} WARNING):\n`);
    for (const c of remaining) {
      console.log(formatCheck(c));
    }
    console.log();
    return;
  }

  // Show inline ignores summary
  let totalIgnores = 0;
  for (const [, fileIgnores] of allIgnores) {
    for (const [, rules] of Object.entries(fileIgnores)) {
      totalIgnores += rules.size;
    }
  }
  const ignoredCount = all.length - filtered.length;

  if (format === "json") {
    console.log(JSON.stringify({
      checks: filtered,
      total: filtered.length,
      ignoredCount,
      inlineIgnores: totalIgnores,
    }, null, 2));
  } else {
    if (showIgnores && totalIgnores > 0) {
      console.log(`\n${BOLD}Inline Ignores${RESET}`);
      console.log(`  ${totalIgnores} ignore(s) en ${allIgnores.size} archivo(s)`);
      for (const [file, lines] of allIgnores) {
        for (const [line, rules] of Object.entries(lines)) {
          console.log(`  ${GRAY}${relative(ROOT, file)}:${line}${RESET} → ${[...rules].join(", ")}`);
        }
      }
      console.log();
    }

    for (const c of filtered) {
      console.log(formatCheck(c));
    }
    console.log(`\nTotal: ${filtered.length} checks${ignoredCount > 0 ? ` (${ignoredCount} ignorados inline)` : ""}`);

    if (filtered.some(c => !c.pass)) {
      const pipeline = buildPipeline(filtered, ctx.graph, ctx.ownership, null, ctx);
      printPipeline(pipeline);
    }
  }
}

if (process.argv[1] && (process.argv[1].endsWith("detect.mjs") || process.argv[1].endsWith("detect.js"))) {
  main().catch(console.error);
}
