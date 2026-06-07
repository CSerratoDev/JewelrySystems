import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { Request } from 'express';

// Usage in controller: @RawBody() body: Buffer
export const RawBody = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): Buffer => {
    const request = ctx.switchToHttp().getRequest<Request>();
    return request.rawBody;
  },
);