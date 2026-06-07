import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AdminUser } from '../entities/admin-user.entity';

export interface JwtPayload {
  sub: string;        // adminUser.id
  email: string;
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy, 'jwt') {
  constructor(
    config: ConfigService,
    @InjectRepository(AdminUser)
    private readonly adminRepo: Repository<AdminUser>,
  ) {
    super({
      // Reads token from Authorization: Bearer <token> header
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: config.get<string>('JWT_ACCESS_SECRET'),
    });
  }

  // Called after token signature is verified — payload is decoded
  async validate(payload: JwtPayload): Promise<AdminUser> {
    const user = await this.adminRepo.findOne({
      where: { id: payload.sub, isActive: true },
    });

    if (!user) throw new UnauthorizedException('Admin account not found or inactive');

    return user;   // attached to request.user by Passport
  }
}