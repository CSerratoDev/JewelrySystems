import {
  Body, Controller, Delete, Get, Param,
  Patch, Post, UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CreateProductDto } from './dto/create-product.dto';
import { UpdateProductDto } from './dto/update-product.dto';

@Controller('admin/products')
@UseGuards(JwtAuthGuard)           // all routes in this controller are protected
export class AdminProductsController {
  constructor(private readonly service: AdminProductsService) {}

  @Get()
  findAll() { return this.service.findAll(); }

  @Post()
  create(@Body() dto: CreateProductDto) { return this.service.create(dto); }

  @Patch(':id')
  update(@Param('id') id: string, @Body() dto: UpdateProductDto) {
    return this.service.update(id, dto);
  }

  @Patch(':id/publish')
  togglePublish(@Param('id') id: string, @Body('isPublished') val: boolean) {
    return this.service.togglePublish(id, val);
  }

  @Delete(':id')
  remove(@Param('id') id: string) { return this.service.remove(id); }
}