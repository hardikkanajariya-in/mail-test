import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, OneToMany } from 'typeorm';
import { EmailMessage } from './email-message.entity.js';

@Entity('email_folders')
export class EmailFolder {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  name: string;

  @Column()
  path: string;

  @Column({ default: 0 })
  totalMessages: number;

  @CreateDateColumn()
  createdAt: Date;

  @OneToMany(() => EmailMessage, (message) => message.folder)
  messages: EmailMessage[];
}
