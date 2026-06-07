import { Column, Entity, ManyToOne, OneToOne, JoinColumn } from 'typeorm';
import { BaseEntity } from '../../../common/entities/base.entity';
import { Product } from '../../products/entities/product.entity';
import { Inventory } from '../../inventory/entities/inventory.entity';

@Entity('variants')
export class Variant extends BaseEntity {
  @ManyToOne(() => Product, (product) => product.variants, {
    onDelete: 'CASCADE',
    nullable: false,
  })
  @JoinColumn({ name: 'product_id' })
  product: Product;

  @Column({ type: 'text', unique: true })
  sku: string;                    // e.g. "RING-14KYG-SZ7"

  @Column({ type: 'text' })
  material: string;               // e.g. "14k Yellow Gold"

  @Column({ type: 'text', nullable: true })
  size: string;                   // null for non-sized items (pendants, etc.)

  @Column({ type: 'numeric', precision: 10, scale: 2, default: 0 })
  priceDelta: number;             // surcharge over product base price

  // Computed helper — use in service layer, not stored in DB
  get finalPrice(): number {
    return Number(this.product?.basePrice ?? 0) + Number(this.priceDelta);
  }

  @OneToOne(() => Inventory, (inventory) => inventory.variant, {
    cascade: true,
  })
  inventory: Inventory;
}