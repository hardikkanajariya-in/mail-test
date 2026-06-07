import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, UpdateDateColumn, OneToMany } from 'typeorm';
import { EmailFolder } from './email-folder.entity.js';
import { EmailMessage } from './email-message.entity.js';

@Entity('email_accounts')
export class EmailAccount {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ unique: true })
  email: string;

  @Column()
  username: string;

  @Column()
  encryptedPassword: string;

  @Column()
  imapHost: string;

  @Column()
  imapPort: number;

  @Column({ default: true })
  imapSecure: boolean;

  @Column()
  smtpHost: string;

  @Column()
  smtpPort: number;

  @Column({ default: true })
  smtpSecure: boolean;

  @Column({ type: 'timestamp', nullable: true })
  lastSyncAt: Date;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;

  @OneToMany(() => EmailFolder, (folder) => folder.account)
  folders: EmailFolder[];

  @OneToMany(() => EmailMessage, (message) => message.account)
  messages: EmailMessage[];
}
