```typescript
// src/features/<domain>/di.ts
// ── FUENTE ÚNICA de registro DI INTERNO del feature <Domain> ──
//
// Este archivo registra SOLO las dependencias internas del feature:
// repositorios y CASOS DE USO DE NEGOCIO (DDD).
//
// NOTA: los casos de uso se nombran por su intención de dominio
// (PlaceOrder, RegisterUser, CloseAccount), NO por operaciones CRUD.
// El CRUD vive en el repository, no aquí.
//
// Para servicios compartidos con otras features (vía shared/contracts/),
// crear service-provider.ts en la raíz del feature.
//
// Reglas:
// - Si el repositorio exporta un modelo Mongoose (model()), usar container.register() con useValue.
// - Para entidades compartidas desde platform/domain/, usar path alias @/domain/.
// - No registrar dependencias de otros features aquí.

import { container } from "tsyringe";
import type { I<Domain>Repository } from "./domain/repositories/I<Domain>.repository.js";
import { <Domain>Repository } from "./adapters/out/persistence/repositories/<Domain>.repository.js";
import { <BusinessAction> } from "./application/use-cases/<BusinessAction>.uc.js";
// import { <OtherBusinessAction> } from "./application/use-cases/<OtherBusinessAction>.uc.js";

// ── Repositorio ──
// Si <Domain>Repository es una clase (implementación estándar):
container.registerSingleton<I<Domain>Repository>("I<Domain>Repository", <Domain>Repository);

// Si <Domain>Repository es un modelo Mongoose (export default model()), usar:
// import <Domain>Model from "./adapters/out/persistence/schemas/<Domain>.schema.js";
// container.register<I<Domain>Repository>("I<Domain>Repository", { useValue: <Domain>Model as any });

// ── Casos de Uso de Negocio ──
container.registerSingleton(<BusinessAction>);
// container.registerSingleton(<OtherBusinessAction>);
```
