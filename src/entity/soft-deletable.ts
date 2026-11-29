/**
 * Interface for entities that support soft deletion.
 *
 * @deprecated Declare `deletedAt` and `deletedBy` fields on your class, or use your ORM's soft delete (TypeORM `@DeleteDateColumn`, MikroORM filters). Removed in 5.0.
 */
export interface SoftDeletable {
  readonly deletedAt?: Date | undefined;
  readonly deletedBy?: string | undefined;
  readonly isDeleted: boolean;
  readonly isHardDeleted: boolean;
  /** Does not check that `deletedAt` is a valid `Date` (the audit setters do). Not fixed before removal. */
  markAsDeleted(deletedAt: Date, deletedBy: string): void;
  markAsHardDeleted(): void;
  restore(): void;
}

/**
 * Mixin factory for soft delete behavior.
 *
 * @example
 * class Post implements SoftDeletable {
 *   private readonly _softDelete = createSoftDeletable();
 *   get isDeleted() { return this._softDelete.isDeleted; }
 *   markAsDeleted(at: Date, by: string) { this._softDelete.markAsDeleted(at, by); }
 *   // ...
 * }
 *
 * @deprecated Declare `deletedAt` and `deletedBy` fields on your class, or use your ORM's soft delete (TypeORM `@DeleteDateColumn`, MikroORM filters). Removed in 5.0.
 */
export function createSoftDeletable(): SoftDeletable {
  let _deletedAt: Date | undefined;
  let _deletedBy: string | undefined;
  let _isDeleted = false;
  let _isHardDeleted = false;

  return {
    get deletedAt(): Date | undefined {
      return _deletedAt;
    },
    get deletedBy(): string | undefined {
      return _deletedBy;
    },
    get isDeleted(): boolean {
      return _isDeleted;
    },
    get isHardDeleted(): boolean {
      return _isHardDeleted;
    },

    markAsDeleted(deletedAt: Date, deletedBy: string): void {
      _deletedAt = deletedAt;
      _deletedBy = deletedBy;
      _isDeleted = true;
    },

    markAsHardDeleted(): void {
      _isHardDeleted = true;
      _isDeleted = true;
    },

    restore(): void {
      _deletedAt = undefined;
      _deletedBy = undefined;
      _isDeleted = false;
      _isHardDeleted = false;
    },
  };
}
