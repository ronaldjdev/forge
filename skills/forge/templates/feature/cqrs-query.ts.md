```typescript
// src/features/<domain>/application/queries/<ReadModel>Query.ts
// Nombre de intención de negocio (GetOrderSummary, GetDashboardStats, GetUserActivity)
import { injectable, inject } from "tsyringe";
import type { I<Domain>ReadRepository } from "../../adapters/out/read/I<Domain>ReadRepository.js";

export type <ReadModel>QueryResult = {
  // DTO plano desnormalizado para lectura
  id: string;
  // campos optimizados para consulta
};

@injectable()
export class <ReadModel>Query {
  constructor(
    @inject(I<Domain>ReadRepository)
    private readonly readRepo: I<Domain>ReadRepository,
  ) {}

  async execute(id: string): Promise<<ReadModel>QueryResult | null> {
    return this.readRepo.findById(id);
  }
}

// Query con filtros
export class <ReadModelList>Query {
  constructor(
    @inject(I<Domain>ReadRepository)
    private readonly readRepo: I<Domain>ReadRepository,
  ) {}

  async execute(filters: {
    page?: number;
    limit?: number;
    sort?: string;
    filter?: Record<string, string>;
  }): Promise<{ data: <ReadModel>QueryResult[]; total: number }> {
    return this.readRepo.findMany(filters);
  }
}
```
