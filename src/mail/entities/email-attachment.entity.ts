import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, ManyToOne, JoinColumn } from 'typeorm';
import { EmailMessage } from './email-message.entity.js';

@Entity('email_attachments')
export class EmailAttachment {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  emailId: string;

  @Column()
  filename: string;

  @Column()
  contentType: string;

  @Column()
  size: number;

  @Column()
  storagePath: string;

  @Column({ nullable: true })
  contentId: string;

  @CreateDateColumn()
  createdAt: Date;

  @ManyToOne(() => EmailMessage, (message) => message.attachments, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'emailId' })
  message: EmailMessage;
}
