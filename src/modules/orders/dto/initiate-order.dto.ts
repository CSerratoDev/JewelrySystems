import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsEmail,
  IsInt,
  IsOptional,
  IsString,
  Min,
  ValidateNested,
} from 'class-validator';

// ── Nested: each line item in the cart ────────────────────────
export class OrderItemDto {
  @IsString()
  variantId: string;

  @IsInt()
  @Min(1)
  quantity: number;
}

// ── Nested: shipping destination ──────────────────────────────
export class ShippingAddressDto {
  @IsString()
  line1: string;

  @IsOptional()
  @IsString()
  line2?: string;

  @IsString()
  city: string;

  @IsString()
  state: string;

  @IsString()
  postalCode: string;

  @IsString()
  country: string;
}

// ── Root DTO ───────────────────────────────────────────────────
export class InitiateOrderDto {
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })  // validates each OrderItemDto in the array
  @Type(() => OrderItemDto)
  items: OrderItemDto[];

  @IsEmail()
  customerEmail: string;

  @IsString()
  customerName: string;

  @ValidateNested()
  @Type(() => ShippingAddressDto)
  shippingAddress: ShippingAddressDto;
}