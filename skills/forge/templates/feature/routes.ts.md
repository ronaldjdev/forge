```typescript
// src/features/<domain>/adapters/in/http/routes/<Domain>.routes.ts
//
// IMPORTANTE: Los nombres de método del controller deben coincidir
// con los invocados aquí. Cada endpoint delega en un caso de uso de negocio.
// Los métodos del controller se nombran con sufijo "Handler".

import { Router } from "express";
import { container } from "tsyringe";
import { <Domain>Controller } from "../controllers/<Domain>.controller.js";

const router = Router();
const controller = container.resolve(<Domain>Controller);

router.post("/", controller.<businessAction>Handler);
router.get("/:id", controller.<otherBusinessAction>Handler);

export default router;
```
