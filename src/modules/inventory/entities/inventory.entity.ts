import {
  Column,
  Entity,
  JoinColumn,
  OneToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
  AfterLoad,
} from 'typeorm';
import { Variant } from '../../variants/entities/variant.entity';

@Entity('inventory')
export class Inventory {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @OneToOne(() => Variant, (variant) => variant.inventory, {
    onDelete: 'CASCADE',
    nullable: false,
  })
  @JoinColumn({ name: 'variant_id' })
  variant: Variant;

  @Column({ type: 'int', default: 0 })
  stockQuantity: number;

  // Units currently held in active (unpaid) checkout sessions
  @Column({ type: 'int', default: 0 })
  reserved: number;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;

  // Derived field — populated after entity loads, never persisted
  availableQuantity: number;

  @AfterLoad()
  computeAvailable() {
    this.availableQuantity = this.stockQuantity - this.reserved;
  }
}