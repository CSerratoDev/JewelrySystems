import { Body, Controller, Get, Param, Patch, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { OrderStatus } from '../orders/entities/order.entity';
import { AdminOrdersService } from './admin-orders.service';

@Controller('admin/orders')
@UseGuards(JwtAuthGuard)
export class AdminOrdersController {
  constructor(private readonly service: AdminOrdersService) {}

  @Get()
  findAll(
    @Query('page')   page   = '1',
    @Query('limit')  limit  = '20',
    @Query('status') status?: OrderStatus,
  ) {
    return this.service.findAll({
      page:   parseInt(page, 10),
      limit:  parseInt(limit, 10),
      status,
    });
  }

  @Get('metrics')
  getMetrics() { return this.service.getDashboardMetrics(); }

  @Patch(':id/status')
  updateStatus(
    @Param('id') id: string,
    @Body('status') status: OrderStatus,
  ) {
    return this.service.updateStatus(id, status);
  }
}