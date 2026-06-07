import { Column, Entity, CreateDateColumn } from 'typeorm';
import { BaseEntity } from '../../../common/entities/base.entity';

@Entity('admin_users')
export class AdminUser extends BaseEntity {
  @Column({ type: 'text', unique: true })
  email: string;

  @Column({ type: 'text' })
  passwordHash: string;           // bcrypt — never store plaintext

  @Column({ type: 'text' })
  name: string;

  @Column({ type: 'text', nullable: true })
  refreshTokenHash: string | null; // stored hashed — raw token never persisted

  @Column({ type: 'boolean', default: true })
  isActive: boolean;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}