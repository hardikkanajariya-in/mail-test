import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, ManyToOne, JoinColumn, OneToMany } from 'typeorm';
import { EmailAccount } from './email-account.entity';
import { EmailMessage } from './email-message.entity';

@Entity('email_folders')
export class EmailFolder {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  accountId: string;

  @Column()
  name: string;

  @Column()
  path: string;

  @Column({ default: 0 })
  totalMessages: number;

  @CreateDateColumn()
  createdAt: Date;

  @ManyToOne(() => EmailAccount, (account) => account.folders, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'accountId' })
  account: EmailAccount;

  @OneToMany(() => EmailMessage, (message) => message.folder)
  messages: EmailMessage[];
}
