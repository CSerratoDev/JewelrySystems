import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Order, OrderStatus } from '../orders/entities/order.entity';

@Injectable()
export class AdminOrdersService {
  constructor(
    @InjectRepository(Order)
    private readonly orderRepo: Repository<Order>,
  ) {}

  async findAll(params: { page: number; limit: number; status?: OrderStatus }) {
    const { page, limit, status } = params;

    const qb = this.orderRepo
      .createQueryBuilder('order')
      .leftJoinAndSelect('order.items', 'item')
      .leftJoinAndSelect('item.variant', 'variant')
      .leftJoinAndSelect('variant.product', 'product')
      .orderBy('order.createdAt', 'DESC')
      .skip((page - 1) * limit)
      .take(limit);

    if (status) qb.where('order.status = :status', { status });

    const [orders, total] = await qb.getManyAndCount();

    return {
      data: orders,
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
    };
  }

  async getDashboardMetrics() {
    const [totalOrders, revenue, pendingOrders, recentOrders] = await Promise.all([
      this.orderRepo.count(),

      this.orderRepo
        .createQueryBuilder('order')
        .select('SUM(order.totalAmount)', 'total')
        .where('order.status IN (:...statuses)', {
          statuses: [OrderStatus.PAID, OrderStatus.SHIPPED, OrderStatus.DELIVERED],
        })
        .getRawOne<{ total: string }>(),

      this.orderRepo.count({ where: { status: OrderStatus.PENDING } }),

      this.orderRepo.find({
        order: { createdAt: 'DESC' },
        take: 5,
        relations: ['items'],
      }),
    ]);

    return {
      totalOrders,
      totalRevenue:  parseFloat(revenue?.total ?? '0'),
      pendingOrders,
      recentOrders,
    };
  }

  async updateStatus(id: string, status: OrderStatus) {
    await this.orderRepo.update({ id }, { status });
    return this.orderRepo.findOne({ where: { id } });
  }
}