import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { AdminUser } from '../../modules/auth/entities/admin-user.entity';

// Clean way to access the authenticated admin in any controller
// @CurrentUser() admin: AdminUser
export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AdminUser => {
    return ctx.switchToHttp().getRequest().user;
  },
);