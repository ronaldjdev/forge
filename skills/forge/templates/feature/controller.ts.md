```typescript
// src/features/<domain>/adapters/in/http/controllers/<Domain>.controller.ts
//
// IMPORTANTE — Convenciones:
// 1. El controller es un adapter HTTP: parsea el request, invoca CASOS DE USO
//    DE NEGOCIO (DDD), responde. No contiene lógica de negocio ni CRUD.
// 2. Nombres de método: expresan la acción HTTP que orquesta, con sufijo
//    "Handler" (ej: placeOrderHandler). Coinciden con las rutas.
// 3. Los casos de uso se resuelven via @inject() — el di.ts del feature los registra.
// 4. NUNCA inyectar repositorios directo aquí — siempre a través de casos de uso.

import { injectable, inject } from "tsyringe";
import type { Request, Response, NextFunction } from "express";
import { <BusinessAction> } from "../../application/use-cases/<BusinessAction>.uc.js";
import { <OtherBusinessAction> } from "../../application/use-cases/<OtherBusinessAction>.uc.js";

@injectable()
export class <Domain>Controller {
  constructor(
    @inject(<BusinessAction>) private readonly <businessAction>: <BusinessAction>,
    @inject(<OtherBusinessAction>) private readonly <otherBusinessAction>: <OtherBusinessAction>,
  ) {}

  // Ejemplo: POST /  → caso de uso de negocio (PlaceOrder, RegisterUser, ...)
  <businessAction>Handler = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await this.<businessAction>.execute(req.body);
      res.status(201).json({ data: result });
    } catch (error) {
      next(error);
    }
  };

  // Ejemplo: GET /:id → caso de uso de consulta de negocio
  <otherBusinessAction>Handler = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await this.<otherBusinessAction>.execute(req.params.id);
      res.status(200).json({ data: result });
    } catch (error) {
      next(error);
    }
  };
}
```
