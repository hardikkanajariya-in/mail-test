import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, ManyToOne, JoinColumn, OneToMany, Index } from 'typeorm';
import { EmailAccount } from './email-account.entity.js';
import { EmailFolder } from './email-folder.entity.js';
import { EmailAttachment } from './email-attachment.entity.js';

@Entity('email_messages')
@Index(['accountId', 'folderId', 'uid'], { unique: true }) // Unique constraint to prevent duplicate messages in the same folder
export class EmailMessage {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  accountId: string;

  @Column()
  folderId: string;

  @Column()
  uid: number;

  @Column({ nullable: true })
  messageId: string;

  @Column({ nullable: true })
  threadId: string;

  @Column({ nullable: true, type: 'text' })
  subject: string;

  @Column({ type: 'text' })
  fromAddress: string;

  @Column({ type: 'text' })
  toAddress: string;

  @Column({ nullable: true, type: 'text' })
  ccAddress: string;

  @Column({ nullable: true, type: 'text' })
  bccAddress: string;

  @Column({ nullable: true, type: 'text' })
  replyTo: string;

  @Column({ nullable: true, type: 'text' })
  bodyText: string;

  @Column({ nullable: true, type: 'text' })
  bodyHtml: string;

  @Column({ default: false })
  hasAttachments: boolean;

  @Column({ default: 0 })
  attachmentCount: number;

  @Column({ default: false })
  isRead: boolean;

  @Column({ default: false })
  isFlagged: boolean;

  @Column({ type: 'timestamp' })
  receivedAt: Date;

  @CreateDateColumn()
  createdAt: Date;

  @ManyToOne(() => EmailAccount, (account) => account.messages, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'accountId' })
  account: EmailAccount;

  @ManyToOne(() => EmailFolder, (folder) => folder.messages, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'folderId' })
  folder: EmailFolder;

  @OneToMany(() => EmailAttachment, (attachment) => attachment.message)
  attachments: EmailAttachment[];
}
