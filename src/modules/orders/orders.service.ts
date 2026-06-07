import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { InitiateOrderDto } from './dto/initiate-order.dto';
import { Order, OrderStatus } from './entities/order.entity';
import { OrderItem } from './entities/order-item.entity';
import { Variant } from '../variants/entities/variant.entity';
import { InventoryService } from '../inventory/inventory.service';
import { StripeService } from '../stripe/stripe.service';

export interface InitiateOrderResult {
  orderId: string;
  clientSecret: string;  // returned to frontend for Stripe.js
}

// Enriched item: DTO item + price data fetched from DB
interface EnrichedItem {
  variant: Variant;
  quantity: number;
  unitPrice: number;
}

@Injectable()
export class OrdersService {
  private readonly logger = new Logger(OrdersService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly inventoryService: InventoryService,
    private readonly stripeService: StripeService,
  ) {}

  async initiateOrder(dto: InitiateOrderDto): Promise<InitiateOrderResult> {
    // ── PHASE 1: Validate & Enrich ─────────────────────────────────────────
    // Load all variants in ONE query (not N queries in a loop)
    const variantIds = dto.items.map((i) => i.variantId);
    const enrichedItems = await this.loadAndValidateVariants(variantIds, dto);

    // Calculate total before entering the transaction
    const totalAmount = enrichedItems.reduce(
      (sum, item) => sum + item.unitPrice * item.quantity,
      0,
    );

    // ── PHASE 2: DB Transaction (Reserve + Create Order) ───────────────────
    let order: Order;

    try {
      order = await this.dataSource.transaction(async (manager: EntityManager) => {
        // 2a. Attempt to reserve stock for all items
        const reservationResults = await this.inventoryService.reserveItems(
          enrichedItems.map((i) => ({
            variantId: i.variant.id,
            quantity: i.quantity,
          })),
          manager,
        );

        // 2b. Check if any reservation failed
        const failedItem = reservationResults.find((r) => !r.success);
        if (failedItem) {
          // Throwing inside a transaction automatically triggers rollback
          // Any partial reservations that succeeded are unwound by the DB
          const failedVariant = enrichedItems.find(
            (i) => i.variant.id === failedItem.variantId,
          );
          throw new BadRequestException(
            `"${failedVariant?.variant.sku}" is out of stock or has insufficient quantity.`,
          );
        }

        // 2c. All reservations succeeded — persist the Order
        const newOrder = manager.create(Order, {
          customerEmail:   dto.customerEmail,
          customerName:    dto.customerName,
          shippingAddress: dto.shippingAddress,
          totalAmount:     totalAmount,
          status:          OrderStatus.PENDING,
          // stripePaymentIntent: set AFTER Stripe call succeeds
        });

        const savedOrder = await manager.save(Order, newOrder);

        // 2d. Persist OrderItems with price snapshot
        const orderItems = enrichedItems.map((item) =>
          manager.create(OrderItem, {
            order:     { id: savedOrder.id },
            variant:   { id: item.variant.id },
            quantity:  item.quantity,
            unitPrice: item.unitPrice,  // snapshot — immutable historical record
          }),
        );

        await manager.save(OrderItem, orderItems);

        this.logger.log(
          `Order ${savedOrder.id} created with ${orderItems.length} items. ` +
          `Stock reserved. Total: $${totalAmount}`,
        );

        return savedOrder;
      });
    } catch (error) {
      // Re-throw NestJS HTTP exceptions as-is (e.g. our BadRequestException)
      // They already have the right status code and message
      if (error?.status) throw error;

      this.logger.error('Transaction failed during order initiation', error);
      throw new BadRequestException('Could not process your order. Please try again.');
    }

    // ── PHASE 3: Stripe PaymentIntent ──────────────────────────────────────
    // This runs AFTER the DB transaction commits.
    // If Stripe fails here, the DB order exists with reserved stock
    // but no payment intent — we must compensate.
    let paymentIntent: Awaited<ReturnType<typeof this.stripeService.createPaymentIntent>>;

    try {
      paymentIntent = await this.stripeService.createPaymentIntent({
        amountInCents:  Math.round(totalAmount * 100), // $99.99 → 9999 cents
        currency:       'usd',
        orderId:        order.id,
        customerEmail:  dto.customerEmail,
      });
    } catch (stripeError) {
      // ── COMPENSATING TRANSACTION ────────────────────────────────────────
      // Stripe failed AFTER the DB committed — we cannot rollback.
      // Instead, we release the stock reservations and cancel the order.
      this.logger.error(
        `Stripe PaymentIntent failed for order ${order.id}. Releasing reservations.`,
        stripeError,
      );

      await this.compensate(order.id, enrichedItems);

      throw new BadRequestException(
        'Payment provider unavailable. Your cart has been released. Please try again.',
      );
    }

    // ── PHASE 4: Bind PaymentIntent to Order ───────────────────────────────
    // Update the order with the Stripe ID — this is what the webhook uses
    // to find our order when payment completes
    await this.dataSource.manager.update(Order,
      { id: order.id },
      {
        stripePaymentIntent: paymentIntent.id,
        status: OrderStatus.PENDING,
      },
    );

    this.logger.log(
      `PaymentIntent ${paymentIntent.id} bound to order ${order.id}`,
    );

    return {
      orderId:      order.id,
      clientSecret: paymentIntent.client_secret,
    };
  }

  // ── Private Helpers ──────────────────────────────────────────────────────

  private async loadAndValidateVariants(
    variantIds: string[],
    dto: InitiateOrderDto,
  ): Promise<EnrichedItem[]> {
    // Single query — joins product for base_price access
    const variants = await this.dataSource
      .getRepository(Variant)
      .createQueryBuilder('variant')
      .leftJoinAndSelect('variant.product', 'product')
      .whereInIds(variantIds)
      .getMany();

    // Verify every requested variant actually exists in the DB
    if (variants.length !== variantIds.length) {
      const foundIds = new Set(variants.map((v) => v.id));
      const missing  = variantIds.filter((id) => !foundIds.has(id));
      throw new NotFoundException(`Variant(s) not found: ${missing.join(', ')}`);
    }

    // Map back to dto items order, attaching price at purchase time
    return dto.items.map((dtoItem) => {
      const variant = variants.find((v) => v.id === dtoItem.variantId);

      // finalPrice = basePrice + priceDelta (e.g. 18k gold surcharge)
      const unitPrice =
        Number(variant.product.basePrice) + Number(variant.priceDelta);

      return {
        variant,
        quantity: dtoItem.quantity,
        unitPrice,
      };
    });
  }

  private async compensate(
    orderId: string,
    enrichedItems: EnrichedItem[],
  ): Promise<void> {
    // Run compensation in its own transaction so it's also atomic
    await this.dataSource.transaction(async (manager) => {
      // 1. Release stock reservations
      await this.inventoryService.releaseItems(
        enrichedItems.map((i) => ({
          variantId: i.variant.id,
          quantity:  i.quantity,
        })),
        manager,
      );

      // 2. Mark order as cancelled so it doesn't linger as 'pending'
      await manager.update(Order,
        { id: orderId },
        { status: OrderStatus.CANCELLED },
      );
    });

    this.logger.log(`Compensation complete for order ${orderId}`);
  }
}