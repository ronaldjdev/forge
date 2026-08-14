```typescript
// src/features/<domain>/application/use-cases/<BusinessAction>.uc.ts
//
// ── CASO DE USO DE NEGOCIO (DDD) ──
// El nombre expresa la INTENCIÓN del dominio en lenguaje ubicuo,
// NO una operación CRUD técnica:
//   ✅ PlaceOrder.uc.ts, RegisterUser.uc.ts, CloseAccount.uc.ts
//   ❌ Create<Domain>.uc.ts, Update<Domain>.uc.ts (CRUD técnico)
//
// Reglas:
// - El CRUD (create/update/delete/find) vive en el repository:
//   adapters/out/persistence/repositories/<Domain>.repository.ts
// - El caso de uso orquesta el dominio: valida, compone y delega en repos.
// - El input es un comando de dominio (DTO de intención), no Partial<Entity>.

import { injectable, inject } from "tsyringe";
import type { <Domain> } from "../../domain/entities/<Domain>.entity.js";
import type { I<Domain>Repository } from "../../domain/repositories/I<Domain>.repository.js";
import { UseCaseError } from "@/shared/errors/UseCaseError.js";
// Opcional: errores de dominio y eventos
// import { <Domain>NotFoundError } from "../../domain/errors/<Domain>NotFound.error.js";
// import type { IEventBus } from "@/platform/events/IEventBus.js";
// import { <Domain>CreatedEvent } from "../../domain/events/<Domain>Created.event.js";

export interface <BusinessAction>Command {
  // Campos que expresa la intención del dominio
  // ej: orderId, customerId, items, totalAmount
}

@injectable()
export class <BusinessAction> {
  constructor(
    @inject(I<Domain>Repository) private readonly repo: I<Domain>Repository,
    // @inject(IEventBus) private readonly eventBus: IEventBus,
  ) {}

  async execute(command: <BusinessAction>Command): Promise<<Domain>> {
    if (!command) throw new UseCaseError("Comando requerido");

    // 1. Validaciones de invariantes de negocio
    // 2. Componer/transformar el agregado o entidad
    // 3. Delegar en el repository (métodos de intención, no CRUD genérico)
    const entity = await this.repo.<domainMethod>(command);
    // Opcional: emitir evento de dominio
    // this.eventBus.publish(new <Domain>CreatedEvent(entity.id));
    return entity;
  }
}
```
