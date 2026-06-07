import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Inventory } from '../inventory/entities/inventory.entity';

@Injectable()
export class AdminInventoryService {
  constructor(
    @InjectRepository(Inventory)
    private readonly inventoryRepo: Repository<Inventory>,
  ) {}

  findAllWithVariants() {
    return this.inventoryRepo
      .createQueryBuilder('inv')
      .leftJoinAndSelect('inv.variant', 'variant')
      .leftJoinAndSelect('variant.product', 'product')
      .orderBy('product.title', 'ASC')
      .addOrderBy('variant.material', 'ASC')
      .getMany();
  }

  async adjustStock(
    variantId: string,
    delta: number,
    reason: string,
    adminId: string,
  ) {
    const inv = await this.inventoryRepo.findOne({
      where: { variant: { id: variantId } },
    });

    if (!inv) throw new BadRequestException('Inventory record not found');

    const newQty = inv.stockQuantity + delta;
    if (newQty < 0) {
      throw new BadRequestException(
        `Adjustment would result in negative stock (current: ${inv.stockQuantity}, delta: ${delta})`,
      );
    }

    await this.inventoryRepo.update(
      { id: inv.id },
      { stockQuantity: newQty },
    );

    // TODO: persist to an audit_log table
    // { variantId, delta, reason, adminId, previousQty: inv.stockQuantity, newQty }

    return { variantId, previousQty: inv.stockQuantity, newQty, delta, reason };
  }
}