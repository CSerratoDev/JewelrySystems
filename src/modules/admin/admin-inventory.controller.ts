import { Body, Controller, Get, Param, Patch, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AdminUser } from '../auth/entities/admin-user.entity';
import { AdminInventoryService } from './admin-inventory.service';

class AdjustStockDto {
  delta: number;           // positive = restock, negative = correction
  reason: string;          // e.g. "Received shipment", "Damage write-off"
}

@Controller('admin/inventory')
@UseGuards(JwtAuthGuard)
export class AdminInventoryController {
  constructor(private readonly service: AdminInventoryService) {}

  @Get()
  findAll() { return this.service.findAllWithVariants(); }

  @Patch(':variantId/adjust')
  adjust(
    @Param('variantId') variantId: string,
    @Body() dto: AdjustStockDto,
    @CurrentUser() admin: AdminUser,
  ) {
    return this.service.adjustStock(variantId, dto.delta, dto.reason, admin.id);
  }
}