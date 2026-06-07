import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { StripeWebhookController } from './stripe-webhook.controller';
import { StripeWebhookProcessor } from './stripe-webhook.processor';
import { StripeModule } from '../stripe/stripe.module';
import { InventoryModule } from '../inventory/inventory.module';
import { Order } from '../orders/entities/order.entity';
import { OrderItem } from '../orders/entities/order-item.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([Order, OrderItem]),
    StripeModule,     // provides StripeService (constructWebhookEvent)
    InventoryModule,  // provides InventoryService (confirmSales, releaseItems)
  ],
  controllers: [StripeWebhookController],
  providers: [StripeWebhookProcessor],
})
export class WebhooksModule {}