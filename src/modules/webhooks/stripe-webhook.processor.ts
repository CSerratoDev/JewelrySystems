import {
  Injectable,
  Logger,
  InternalServerErrorException,
} from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import Stripe from 'stripe';
import { Order, OrderStatus } from '../orders/entities/order.entity';
import { OrderItem } from '../orders/entities/order-item.entity';
import { InventoryService } from '../inventory/inventory.service';

@Injectable()
export class StripeWebhookProcessor {
  private readonly logger = new Logger(StripeWebhookProcessor.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly inventoryService: InventoryService,
  ) {}

  // ── payment_intent.succeeded ──────────────────────────────────────────────
  // Fired when the customer's payment is confirmed by Stripe.
  // This is the ONLY place we physically decrement stock.
  async handlePaymentSucceeded(
    paymentIntent: Stripe.PaymentIntent,
  ): Promise<void> {
    const { id: stripePaymentIntentId, metadata } = paymentIntent;

    this.logger.log(`Processing payment success: ${stripePaymentIntentId}`);

    await this.dataSource.transaction(async (manager: EntityManager) => {
      // ── IDEMPOTENCY GUARD ───────────────────────────────────────────────
      // Lock the order row for this transaction to prevent
      // a second concurrent webhook from processing simultaneously
      const order = await manager
        .getRepository(Order)
        .createQueryBuilder('order')
        .setLock('pessimistic_write')           // SELECT ... FOR UPDATE
        .where('order.stripePaymentIntent = :id', { id: stripePaymentIntentId })
        .getOne();

      if (!order) {
        // This can happen if /initiate never bound the PaymentIntent
        // to an order — log it but don't throw (Stripe would retry forever)
        this.logger.warn(
          `No order found for PaymentIntent ${stripePaymentIntentId}. Skipping.`,
        );
        return;
      }

      // ── IDEMPOTENCY: Skip if already processed ──────────────────────────
      // This is the key guard against duplicate webhook deliveries.
      // If this event already ran, status is 'paid' — we do nothing.
      if (order.status !== OrderStatus.PENDING) {
        this.logger.warn(
          `Order ${order.id} already in status "${order.status}". ` +
          `Duplicate webhook ignored.`,
        );
        return;  // idempotent — safe to return 200 to Stripe
      }

      // ── LOAD ORDER ITEMS ────────────────────────────────────────────────
      const orderItems = await manager.getRepository(OrderItem).find({
        where: { order: { id: order.id } },
        relations: ['variant'],
      });

      if (!orderItems.length) {
        this.logger.error(`Order ${order.id} has no items. Data integrity issue.`);
        throw new InternalServerErrorException('Order items missing');
      }

      // ── CONFIRM INVENTORY ───────────────────────────────────────────────
      // This atomically:
      //   stock_quantity -= quantity   (permanent decrement)
      //   reserved       -= quantity   (release the reservation)
      await this.inventoryService.confirmSales(
        orderItems.map((item) => ({
          variantId: item.variant.id,
          quantity:  item.quantity,
        })),
        manager,
      );

      // ── UPDATE ORDER STATUS ─────────────────────────────────────────────
      await manager.update(Order,
        { id: order.id },
        { status: OrderStatus.PAID },
      );

      this.logger.log(
        `✅ Order ${order.id} fulfilled. ` +
        `Stock confirmed for ${orderItems.length} variant(s).`,
      );

      // Post-commit side effects are triggered AFTER the transaction
      // returns — we store what we need to act on them below
      // (see the comment after this transaction block)
    });

    // ── POST-COMMIT SIDE EFFECTS ────────────────────────────────────────
    // Email, analytics, fulfillment queue — these run OUTSIDE the transaction.
    // If they fail, the payment is already confirmed; they can be retried
    // independently without touching inventory or order status.
    await this.triggerPostPaymentSideEffects(stripePaymentIntentId);
  }

  // ── payment_intent.payment_failed ────────────────────────────────────────
  // Fired when the customer's card is declined or authentication fails.
  // We release the stock reservation so others can purchase.
  async handlePaymentFailed(
    paymentIntent: Stripe.PaymentIntent,
  ): Promise<void> {
    const { id: stripePaymentIntentId, last_payment_error } = paymentIntent;

    this.logger.warn(
      `Payment failed for intent ${stripePaymentIntentId}. ` +
      `Reason: ${last_payment_error?.message ?? 'unknown'}`,
    );

    await this.dataSource.transaction(async (manager: EntityManager) => {
      const order = await manager.getRepository(Order).findOne({
        where: { stripePaymentIntent: stripePaymentIntentId },
      });

      if (!order) {
        this.logger.warn(`No order for failed intent ${stripePaymentIntentId}`);
        return;
      }

      // Only release if still pending — don't double-release
      if (order.status !== OrderStatus.PENDING) {
        this.logger.warn(
          `Order ${order.id} not pending (${order.status}). Release skipped.`,
        );
        return;
      }

      const orderItems = await manager.getRepository(OrderItem).find({
        where: { order: { id: order.id } },
        relations: ['variant'],
      });

      // Release all reservations back to available stock
      await this.inventoryService.releaseItems(
        orderItems.map((item) => ({
          variantId: item.variant.id,
          quantity:  item.quantity,
        })),
        manager,
      );

      await manager.update(Order,
        { id: order.id },
        { status: OrderStatus.CANCELLED },
      );

      this.logger.log(
        `🔓 Reservations released for failed order ${order.id}.`,
      );
    });
  }

  // ── charge.refunded ──────────────────────────────────────────────────────
  // Fired when a refund is issued (manually from Stripe dashboard or via API).
  // We restore stock and mark the order refunded.
  async handleChargeRefunded(charge: Stripe.Charge): Promise<void> {
    const { payment_intent, amount_refunded, refunded } = charge;

    // Only process full refunds automatically
    // Partial refunds require manual inventory review
    if (!refunded) {
      this.logger.log(
        `Partial refund of ${amount_refunded} cents. Manual review required.`,
      );
      return;
    }

    const stripePaymentIntentId =
      typeof payment_intent === 'string' ? payment_intent : payment_intent?.id;

    if (!stripePaymentIntentId) {
      this.logger.warn('Refund event missing payment_intent ID. Skipping.');
      return;
    }

    await this.dataSource.transaction(async (manager: EntityManager) => {
      const order = await manager.getRepository(Order).findOne({
        where: { stripePaymentIntent: stripePaymentIntentId },
      });

      if (!order || order.status === OrderStatus.REFUNDED) {
        return;  // idempotent
      }

      const orderItems = await manager.getRepository(OrderItem).find({
        where: { order: { id: order.id } },
        relations: ['variant'],
      });

      // Restore stock quantity (not reserved — item was already sold)
      await Promise.all(
        orderItems.map((item) =>
          manager
            .createQueryBuilder()
            .update('inventory')
            .set({
              stockQuantity: () => `stock_quantity + ${item.quantity}`,
            })
            .where('variant_id = :variantId', { variantId: item.variant.id })
            .execute(),
        ),
      );

      await manager.update(Order,
        { id: order.id },
        { status: OrderStatus.REFUNDED },
      );

      this.logger.log(`↩️  Order ${order.id} refunded. Stock restored.`);
    });
  }

  // ── Side Effects (stub — wire your email service here) ───────────────────
  private async triggerPostPaymentSideEffects(
    stripePaymentIntentId: string,
  ): Promise<void> {
    // TODO: inject MailService and send order confirmation
    // TODO: push to fulfillment queue (BullMQ recommended)
    // TODO: emit analytics event
    this.logger.log(
      `Side effects triggered for PaymentIntent ${stripePaymentIntentId}`,
    );
  }
}