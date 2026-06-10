import { Injectable, Logger, NotFoundException, BadRequestException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { EmailFolder } from '../entities/email-folder.entity.js';
import { EmailMessage } from '../entities/email-message.entity.js';
import { EmailAttachment } from '../entities/email-attachment.entity.js';
import { ImapService } from './imap.service.js';
import { SmtpService, MailAccountConfig } from './smtp.service.js';

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);

  constructor(
    @InjectRepository(EmailFolder)
    private readonly folderRepository: Repository<EmailFolder>,
    @InjectRepository(EmailMessage)
    private readonly messageRepository: Repository<EmailMessage>,
    @InjectRepository(EmailAttachment)
    private readonly attachmentRepository: Repository<EmailAttachment>,
    private readonly imapService: ImapService,
    private readonly smtpService: SmtpService,
  ) {}

  /**
   * Constructs mail account configuration from environment variables
   */
  getAccountConfig(): MailAccountConfig {
    const email = process.env.EMAIL_EMAIL;
    const username = process.env.EMAIL_USERNAME;
    const password = process.env.EMAIL_PASSWORD;
    const imapHost = process.env.EMAIL_IMAP_HOST;
    const imapPort = parseInt(process.env.EMAIL_IMAP_PORT || '993', 10);
    const imapSecure = process.env.EMAIL_IMAP_SECURE !== 'false';
    const smtpHost = process.env.EMAIL_SMTP_HOST;
    const smtpPort = parseInt(process.env.EMAIL_SMTP_PORT || '465', 10);
    const smtpSecure = process.env.EMAIL_SMTP_SECURE !== 'false';

    if (!email || !username || !password || !imapHost || !smtpHost) {
      throw new BadRequestException('Email credentials are not fully configured in environment variables');
    }

    return {
      email,
      username,
      password,
      imapHost,
      imapPort,
      imapSecure,
      smtpHost,
      smtpPort,
      smtpSecure,
    };
  }

  /**
   * Send an email via SMTP
   */
  async sendEmail(payload: any): Promise<any> {
    const config = this.getAccountConfig();
    return await this.smtpService.sendEmail(config, payload);
  }

  /**
   * Sync all folders and historical messages from IMAP
   */
  async syncMailbox(): Promise<void> {
    const config = this.getAccountConfig();
    await this.imapService.syncMailbox(config);
  }

  /**
   * Get all folders
   */
  async getFolders(): Promise<EmailFolder[]> {
    this.getAccountConfig(); // validate configuration
    return await this.folderRepository.find();
  }

  /**
   * Get Inbox messages
   */
  async getInbox(): Promise<EmailMessage[]> {
    this.getAccountConfig(); // validate configuration
    const inboxFolder = await this.folderRepository.createQueryBuilder('folder')
      .where('(LOWER(folder.path) = :inbox OR LOWER(folder.name) = :inbox)', { inbox: 'inbox' })
      .getOne();

    if (!inboxFolder) {
      throw new NotFoundException('Inbox folder not found. Make sure to sync the mailbox.');
    }

    return await this.messageRepository.find({
      where: { folderId: inboxFolder.id },
      order: { receivedAt: 'DESC' },
    });
  }

  /**
   * Get all messages in a specific folder
   */
  async getFolderMessages(folderId: string): Promise<EmailMessage[]> {
    this.getAccountConfig(); // validate configuration
    const folder = await this.folderRepository.findOne({ where: { id: folderId } });
    if (!folder) {
      throw new NotFoundException(`Folder not found with ID: ${folderId}`);
    }

    return await this.messageRepository.find({
      where: { folderId },
      order: { receivedAt: 'DESC' },
    });
  }

  /**
   * Get email message details
   */
  async getEmail(id: string): Promise<EmailMessage> {
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
    const message = await this.messageRepository.findOne({
      where: isUuid ? { id } : { messageId: id },
      relations: ['attachments'],
    });
    if (!message) {
      throw new NotFoundException(`Email message not found with ID: ${id}`);
    }
    return message;
  }

  /**
   * Retrieve attachment metadata
   */
  async getAttachments(emailId: string): Promise<EmailAttachment[]> {
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(emailId);
    const message = await this.messageRepository.findOne({
      where: isUuid ? { id: emailId } : { messageId: emailId },
    });
    if (!message) {
      throw new NotFoundException(`Email message not found with ID: ${emailId}`);
    }
    return await this.attachmentRepository.find({ where: { emailId: message.id } });
  }

  /**
   * Get details for an attachment
   */
  async downloadAttachment(attachmentId: string): Promise<EmailAttachment> {
    const attachment = await this.attachmentRepository.findOne({ where: { id: attachmentId } });
    if (!attachment) {
      throw new NotFoundException(`Attachment not found with ID: ${attachmentId}`);
    }
    return attachment;
  }

  /**
   * Search emails using flexible criteria
   */
  async searchEmails(query: {
    subject?: string;
    sender?: string;
    recipient?: string;
    text?: string;
    fromDate?: string;
    toDate?: string;
  }): Promise<EmailMessage[]> {
    this.getAccountConfig(); // validate configuration
    const qb = this.messageRepository.createQueryBuilder('message');

    if (query.subject) {
      qb.andWhere('message.subject ILIKE :subject', { subject: `%${query.subject}%` });
    }

    if (query.sender) {
      qb.andWhere('message.fromAddress ILIKE :sender', { sender: `%${query.sender}%` });
    }

    if (query.recipient) {
      qb.andWhere('(message.toAddress ILIKE :recipient OR message.ccAddress ILIKE :recipient OR message.bccAddress ILIKE :recipient)', { recipient: `%${query.recipient}%` });
    }

    if (query.text) {
      qb.andWhere('(message.bodyText ILIKE :text OR message.bodyHtml ILIKE :text OR message.subject ILIKE :text)', { text: `%${query.text}%` });
    }

    if (query.fromDate) {
      qb.andWhere('message.receivedAt >= :fromDate', { fromDate: new Date(query.fromDate) });
    }

    if (query.toDate) {
      qb.andWhere('message.receivedAt <= :toDate', { toDate: new Date(query.toDate) });
    }

    qb.orderBy('message.receivedAt', 'DESC');
    return await qb.getMany();
  }
}
