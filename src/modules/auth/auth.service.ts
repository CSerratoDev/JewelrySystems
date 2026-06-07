import {
  Injectable,
  UnauthorizedException,
  ForbiddenException,
  Logger,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import * as bcrypt from 'bcryptjs';
import { AdminUser } from './entities/admin-user.entity';
import { LoginDto } from './dto/login.dto';
import { JwtPayload } from './strategies/jwt.strategy';

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    @InjectRepository(AdminUser)
    private readonly adminRepo: Repository<AdminUser>,
    private readonly jwtService: JwtService,
    private readonly config: ConfigService,
  ) {}

  async login(dto: LoginDto): Promise<AuthTokens & { admin: Partial<AdminUser> }> {
    const admin = await this.adminRepo.findOne({
      where: { email: dto.email, isActive: true },
    });

    // Constant-time comparison prevents timing attacks
    // Even if user doesn't exist, we run bcrypt to avoid timing difference
    const dummyHash = '$2a$12$dummyhashfortimingnormalization000000000000000000000';
    const passwordMatch = await bcrypt.compare(
      dto.password,
      admin?.passwordHash ?? dummyHash,
    );

    if (!admin || !passwordMatch) {
      this.logger.warn(`Failed login attempt for email: ${dto.email}`);
      throw new UnauthorizedException('Invalid credentials');
    }

    const tokens = await this.generateTokens(admin);
    await this.storeRefreshToken(admin.id, tokens.refreshToken);

    return {
      ...tokens,
      admin: { id: admin.id, email: admin.email, name: admin.name },
    };
  }

  async refresh(rawRefreshToken: string): Promise<AuthTokens> {
    let payload: JwtPayload;

    try {
      payload = this.jwtService.verify<JwtPayload>(rawRefreshToken, {
        secret: this.config.get<string>('JWT_REFRESH_SECRET'),
      });
    } catch {
      throw new ForbiddenException('Refresh token invalid or expired');
    }

    const admin = await this.adminRepo.findOne({
      where: { id: payload.sub, isActive: true },
    });

    if (!admin?.refreshTokenHash) throw new ForbiddenException('Session revoked');

    // Verify the stored hash matches the incoming token
    const tokenMatch = await bcrypt.compare(rawRefreshToken, admin.refreshTokenHash);
    if (!tokenMatch) throw new ForbiddenException('Refresh token mismatch');

    const tokens = await this.generateTokens(admin);
    await this.storeRefreshToken(admin.id, tokens.refreshToken);

    return tokens;
  }

  async logout(adminId: string): Promise<void> {
    // Invalidate refresh token — next refresh attempt will fail
    await this.adminRepo.update({ id: adminId }, { refreshTokenHash: null });
  }

  // ── Seed utility — run once to create the first admin ───────────────────
  async seedAdmin(email: string, password: string, name: string): Promise<void> {
    const exists = await this.adminRepo.findOne({ where: { email } });
    if (exists) return;

    const passwordHash = await bcrypt.hash(password, 12);
    await this.adminRepo.save(
      this.adminRepo.create({ email, passwordHash, name }),
    );

    this.logger.log(`Admin user created: ${email}`);
  }

  // ── Private ──────────────────────────────────────────────────────────────

  private async generateTokens(admin: AdminUser): Promise<AuthTokens> {
    const payload: JwtPayload = { sub: admin.id, email: admin.email };

    const [accessToken, refreshToken] = await Promise.all([
      this.jwtService.signAsync(payload, {
        secret:    this.config.get('JWT_ACCESS_SECRET'),
        expiresIn: this.config.get('JWT_ACCESS_EXPIRES'),   // 15m
      }),
      this.jwtService.signAsync(payload, {
        secret:    this.config.get('JWT_REFRESH_SECRET'),
        expiresIn: this.config.get('JWT_REFRESH_EXPIRES'),  // 7d
      }),
    ]);

    return { accessToken, refreshToken };
  }

  private async storeRefreshToken(adminId: string, rawToken: string): Promise<void> {
    // Store only the hash — if DB is breached, tokens can't be replayed
    const refreshTokenHash = await bcrypt.hash(rawToken, 10);
    await this.adminRepo.update({ id: adminId }, { refreshTokenHash });
  }
}