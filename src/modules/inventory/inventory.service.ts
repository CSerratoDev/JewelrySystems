import { Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { InventoryRepository } from './inventory.repository';

// The result of attempting to reserve stock for one item
export interface ReservationResult {
  variantId: string;
  quantity: number;
  success: boolean;
}

@Injectable()
export class InventoryService {
  constructor(private readonly inventoryRepo: InventoryRepository) {}

  // Single variant — used by the frontend stock badge polling
  async getAvailableQuantity(variantId: string): Promise<number> {
    return this.inventoryRepo.getAvailableQuantity(variantId);
  }

  // Bulk reserve — called inside the orders transaction
  // Attempts each item and tracks which succeeded
  // On any failure, the caller (OrdersService) rolls back the transaction
  async reserveItems(
    items: { variantId: string; quantity: number }[],
    manager: EntityManager,
  ): Promise<ReservationResult[]> {
    const results: ReservationResult[] = [];

    for (const item of items) {
      const success = await this.inventoryRepo.reserveStock(
        item.variantId,
        item.quantity,
        manager,
      );

      results.push({ ...item, success });

      // Fail fast — no point trying the rest if one item is out of stock
      // The transaction will be rolled back by the caller
      if (!success) break;
    }

    return results;
  }

  // Release reservations — called as compensating action after Stripe failure
  async releaseItems(
    items: { variantId: string; quantity: number }[],
    manager: EntityManager,
  ): Promise<void> {
    await Promise.all(
      items.map((item) =>
        this.inventoryRepo.releaseReservation(
          item.variantId,
          item.quantity,
          manager,
        ),
      ),
    );
  }

  // Called from Stripe webhook after payment_intent.succeeded
  async confirmSales(
    items: { variantId: string; quantity: number }[],
    manager: EntityManager,
  ): Promise<void> {
    await Promise.all(
      items.map((item) =>
        this.inventoryRepo.confirmSale(
          item.variantId,
          item.quantity,
          manager,
        ),
      ),
    );
  }
}