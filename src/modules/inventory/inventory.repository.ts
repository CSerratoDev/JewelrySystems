import { Injectable } from '@nestjs/common';
import { DataSource, EntityManager, Repository } from 'typeorm';
import { Inventory } from './entities/inventory.entity';

@Injectable()
export class InventoryRepository extends Repository<Inventory> {
  constructor(private dataSource: DataSource) {
    super(Inventory, dataSource.createEntityManager());
  }

  // Lightweight check for the client-side stock badge
  // Called on product page mount — must be fast
  async getAvailableQuantity(variantId: string): Promise<number> {
    const result = await this.createQueryBuilder('inventory')
      .select('inventory.stockQuantity - inventory.reserved', 'available')
      .where('inventory.variant_id = :variantId', { variantId })
      .getRawOne<{ available: string }>();

    return result ? parseInt(result.available, 10) : 0;
  }

  // RESERVE stock when user initiates checkout
  // Uses optimistic locking via affected rows check
  async reserveStock(
    variantId: string,
    quantity: number,
    manager: EntityManager,   // accepts external manager for transaction participation
  ): Promise<boolean> {
    const result = await manager
      .createQueryBuilder()
      .update(Inventory)
      .set({
        reserved: () => `reserved + ${quantity}`,
      })
      .where('variant_id = :variantId', { variantId })
      // The WHERE clause is the atomic guard — only updates if stock is sufficient
      .andWhere('(stock_quantity - reserved) >= :quantity', { quantity })
      .execute();

    // 0 rows affected = stock insufficient = reservation failed
    return result.affected === 1;
  }

  // CONFIRM sale when Stripe webhook fires — runs inside a transaction
  async confirmSale(
    variantId: string,
    quantity: number,
    manager: EntityManager,
  ): Promise<void> {
    await manager
      .createQueryBuilder()
      .update(Inventory)
      .set({
        stockQuantity: () => `stock_quantity - ${quantity}`,
        reserved:      () => `reserved - ${quantity}`,
      })
      .where('variant_id = :variantId', { variantId })
      // Double-guard — prevents decrement below zero even if reservation was lost
      .andWhere('stock_quantity >= :quantity', { quantity })
      .execute();
  }

  // RELEASE reservation if payment fails or session expires
  async releaseReservation(
    variantId: string,
    quantity: number,
    manager: EntityManager,
  ): Promise<void> {
    await manager
      .createQueryBuilder()
      .update(Inventory)
      .set({
        reserved: () => `GREATEST(0, reserved - ${quantity})`,
      })
      // GREATEST(0, ...) prevents reserved from going negative
      .where('variant_id = :variantId', { variantId })
      .execute();
  }
}