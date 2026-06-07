import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
} from '@nestjs/common';
import { InitiateOrderDto } from './dto/initiate-order.dto';
import { OrdersService } from './orders.service';

@Controller('orders')
export class OrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @Post('initiate')
  @HttpCode(HttpStatus.CREATED)
  async initiateOrder(@Body() dto: InitiateOrderDto) {
    const result = await this.ordersService.initiateOrder(dto);

    return {
      success: true,
      data: {
        orderId: result.orderId,
        clientSecret: result.clientSecret,
        // The frontend passes clientSecret to Stripe.js
        // to render the payment form
      },
    };
  }
}