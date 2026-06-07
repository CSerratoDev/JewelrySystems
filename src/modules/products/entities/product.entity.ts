import { Column, Entity, OneToMany } from 'typeorm';
import { BaseEntity } from '../../../common/entities/base.entity';
import { ProductImage } from './product-image.entity';
import { Variant } from 'src/modules/variants/entities/variant.entity';

@Entity('products')
export class Product extends BaseEntity {
  @Column({ type: 'text', unique: true })
  slug: string;                    // e.g. "diamond-solitaire-ring"

  @Column({ type: 'text' })
  title: string;

  @Column({ type: 'text', nullable: true })
  description: string;

  @Column({ type: 'numeric', precision: 10, scale: 2 })
  basePrice: number;

  @Column({ type: 'boolean', default: false })
  isPublished: boolean;

  // Relations — loaded explicitly with QueryBuilder, never eager by default
  @OneToMany(() => Variant, (variant) => variant.product, {
    cascade: true,               // creating a Product can cascade-create Variants
  })
  variants: Variant[];

  @OneToMany(() => ProductImage, (image) => image.product, {
    cascade: true,
  })
  images: ProductImage[];
}