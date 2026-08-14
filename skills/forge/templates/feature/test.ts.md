```typescript
// src/features/<domain>/__tests__/<BusinessAction>.test.ts
//
// Convenciones para tests:
// - Testear CASOS DE USO DE NEGOCIO (DDD), no operaciones CRUD
// - El mock implementa el puerto (I<Domain>Repository) con métodos de intención
// - Usar extension .js en imports (ESM + verbatimModuleSyntax)
// - Usar "as const" para literales que forman parte de union types
// - Usar "result!" (non-null assertion) cuando execute() retorna T | null
// - Usar "(result as any)._id" si _id no existe en el tipo de dominio

import { describe, it, before } from "node:test";
import assert from "node:assert";
import { <BusinessAction> } from "../application/use-cases/<BusinessAction>.uc.js";
import type { I<Domain>Repository } from "../domain/repositories/I<Domain>.repository.js";
import type { <Domain> } from "../domain/entities/<Domain>.entity.js";

class Mock<Domain>Repository implements I<Domain>Repository {
  private store: <Domain>[] = [];

  async findById(id: string): Promise<<Domain> | null> {
    return this.store.find(e => (e as any).id === id) || null;
  }

  async findBy<Criteria>(): Promise<<Domain>[]> {
    return this.store;
  }

  async save(entity: <Domain>): Promise<<Domain>> {
    this.store.push(entity);
    return entity;
  }

  async remove(id: string): Promise<void> {
    this.store = this.store.filter(e => (e as any).id !== id);
  }
}

describe("<BusinessAction>", () => {
  let useCase: <BusinessAction>;
  let mockRepo: Mock<Domain>Repository;

  before(() => {
    mockRepo = new Mock<Domain>Repository();
    useCase = new <BusinessAction>(mockRepo);
  });

  it("debería ejecutar la intención de negocio", async () => {
    const command = { /* campos del comando de dominio */ } as const;
    const result = await useCase.execute(command);
    assert.ok(result!);
    assert.equal((result as any)._id || result!.id, "1");
  });

  it("debería lanzar error si falta el comando", async () => {
    await assert.rejects(
      () => useCase.execute(null as any),
      { message: /requerid|Comando/i }
    );
  });
});
```
