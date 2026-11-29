/**
 * Audit information for entity creation.
 *
 * @deprecated Declare the audit fields on your class, or use your ORM's audit columns (TypeORM `@CreateDateColumn`/`@UpdateDateColumn`, Prisma `@updatedAt`, Drizzle `$onUpdate`). Removed in 5.0.
 */
export interface CreationAudit {
  readonly createdAt: Date;
  readonly createdBy: string;
}

/**
 * Audit information for entity modifications.
 *
 * @deprecated Declare the audit fields on your class, or use your ORM's audit columns (TypeORM `@CreateDateColumn`/`@UpdateDateColumn`, Prisma `@updatedAt`, Drizzle `$onUpdate`). Removed in 5.0.
 */
export interface ModificationAudit {
  readonly updatedAt?: Date | undefined;
  readonly updatedBy?: string | undefined;
}

/**
 * Combined audit interface for entities that track both creation and modification.
 *
 * @deprecated Declare the audit fields on your class, or use your ORM's audit columns (TypeORM `@CreateDateColumn`/`@UpdateDateColumn`, Prisma `@updatedAt`, Drizzle `$onUpdate`). Removed in 5.0.
 */
export interface FullAudit extends CreationAudit, ModificationAudit {}
