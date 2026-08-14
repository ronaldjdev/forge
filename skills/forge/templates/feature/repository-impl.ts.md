```typescript
// src/features/<domain>/adapters/out/persistence/repositories/<Domain>.repository.ts
//
// ── IMPLEMENTACIÓN DEL PUERTO (CRUD TÉCNICO VIVE AQUÍ) ──
// Este archivo es el ÚNICO lugar del feature donde se ejecuta CRUD
// (create/update/delete/find contra la BD).
// Los casos de uso NO implementan CRUD — delegan en este repository.
//
// IMPORTANTE: Si la entidad <Domain> está en platform/domain/entities/ (compartida),
// reemplazar el import relativo por path alias:
//   import type { <Domain> } from "@/domain/entities/<Domain>.js";

import { injectable } from "tsyringe";
import type { <Domain> } from "../../../domain/entities/<Domain>.entity.js";
import type { I<Domain>Repository, <Domain>Query } from "../../../domain/repositories/I<Domain>.repository.js";
import { <Domain>Mapper } from "../../application/mappers/<Domain>.mapper.js";
import <Domain>Model from "../schemas/<Domain>.schema.js";
import { RepositoryError } from "@/shared/errors/RepositoryError.js";

@injectable()
export class <Domain>Repository implements I<Domain>Repository {
  async findById(id: string): Promise<<Domain> | null> {
    try {
      const doc = await <Domain>Model.findById(id).lean();
      return doc ? <Domain>Mapper.toDomain(doc) : null;
    } catch (error: any) {
      throw new RepositoryError("Error al buscar por ID", error);
    }
  }

  async findBy<Criteria>(query: <Domain>Query): Promise<<Domain>[]> {
    try {
      const docs = await <Domain>Model.find(query).lean();
      return docs.map((d: any) => <Domain>Mapper.toDomain(d));
    } catch (error: any) {
      throw new RepositoryError("Error al buscar por criterios", error);
    }
  }

  async save(entity: <Domain>): Promise<<Domain>> {
    try {
      const dto = <Domain>Mapper.toPersistence(entity);
      // upsert: crea si no existe, actualiza si ya existe
      const doc = await <Domain>Model.findByIdAndUpdate(dto.id, dto, { new: true, upsert: true });
      return <Domain>Mapper.toDomain(doc.toObject());
    } catch (error: any) {
      throw new RepositoryError("Error al guardar", error);
    }
  }

  async remove(id: string): Promise<void> {
    try {
      await <Domain>Model.findByIdAndDelete(id);
    } catch (error: any) {
      throw new RepositoryError("Error al eliminar", error);
    }
  }
}
```
