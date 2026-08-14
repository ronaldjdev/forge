```typescript
// src/features/<domain>/domain/repositories/I<Domain>.repository.ts
//
// ── PUERTO DE PERSISTENCIA ──
// El repository es el LUGAR del CRUD. Expone métodos con intención de dominio,
// no CRUD técnico genérico (create/update/delete son detalles de infraestructura).
//
// Los casos de uso DELEGAN aquí sus operaciones de persistencia.
// La implementación concreta vive en:
//   adapters/out/persistence/repositories/<Domain>.repository.ts

import type { <Domain> } from "../entities/<Domain>.entity.js";

export interface I<Domain>Repository {
  // Métodos de intención de negocio (no genéricos):
  findById(id: string): Promise<<Domain> | null>;
  findBy<Criteria>(criteria: <Domain>Query): Promise<<Domain>[]>;
  save(entity: <Domain>): Promise<<Domain>>;   // upsert — crea o actualiza
  remove(id: string): Promise<void>;
}

export interface <Domain>Query {
  // Filtros del dominio, ej: customerId?, status?, pagination
}
```
