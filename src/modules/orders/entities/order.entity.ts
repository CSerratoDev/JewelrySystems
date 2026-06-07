import { Column, Entity, OneToMany } from 'typeorm';
import { BaseEntity } from '../../../common/entities/base.entity';
import { OrderItem } from './order-item.entity';

// Mirrors the PostgreSQL ENUM type
export enum OrderStatus {
  PENDING    = 'pending',
  PAID       = 'paid',
  PROCESSING = 'processing',
  SHIPPED    = 'shipped',
  DELIVERED  = 'delivered',
  CANCELLED  = 'cancelled',
  REFUNDED   = 'refunded',
}

@Entity('orders')
export class Order extends BaseEntity {
  // Idempotency anchor — prevents double-fulfillment from duplicate webhooks
  @Column({ type: 'text', unique: true, nullable: true })
  stripePaymentIntent: string;

  @Column({ type: 'text' })
  customerEmail: string;

  @Column({ type: 'text' })
  customerName: string;

  // Flexible address storage — no need for a separate table
  @Column({ type: 'jsonb' })
  shippingAddress: {
    line1: string;
    line2?: string;
    city: string;
    state: string;
    postalCode: string;
    country: string;
  };

  @Column({
    type: 'enum',
    enum: OrderStatus,
    default: OrderStatus.PENDING,
  })
  status: OrderStatus;

  @Column({ type: 'numeric', precision: 10, scale: 2 })
  totalAmount: number;

  @OneToMany(() => OrderItem, (item) => item.order, {
    cascade: true,
  })
  items: OrderItem[];
}