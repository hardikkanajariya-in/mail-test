import { Injectable, Logger, NotFoundException, BadRequestException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import * as fs from 'fs';
import { EmailAccount } from '../entities/email-account.entity.js';
import { EmailFolder } from '../entities/email-folder.entity.js';
import { EmailMessage } from '../entities/email-message.entity.js';
import { EmailAttachment } from '../entities/email-attachment.entity.js';
import { CryptoService } from './crypto.service.js';
import { ImapService } from './imap.service.js';
import { SmtpService } from './smtp.service.js';

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);

  constructor(
    @InjectRepository(EmailAccount)
    private readonly accountRepository: Repository<EmailAccount>,
    @InjectRepository(EmailFolder)
    private readonly folderRepository: Repository<EmailFolder>,
    @InjectRepository(EmailMessage)
    private readonly messageRepository: Repository<EmailMessage>,
    @InjectRepository(EmailAttachment)
    private readonly attachmentRepository: Repository<EmailAttachment>,
    private readonly cryptoService: CryptoService,
    private readonly imapService: ImapService,
    private readonly smtpService: SmtpService,
  ) {}

  /**
   * Add a new email account
   */
  async createAccount(accountData: Partial<EmailAccount>): Promise<EmailAccount> {
    if (!accountData.email || !accountData.username || !accountData.encryptedPassword) {
      throw new BadRequestException('Email, username, and encryptedPassword are required');
    }

    // Encrypt password before storing
    const encrypted = this.cryptoService.encrypt(accountData.encryptedPassword);
    
    const account = new EmailAccount();
    Object.assign(account, accountData);
    account.encryptedPassword = encrypted;

    const savedAccount = await this.accountRepository.save(account);

    // Trigger initial mailbox sync in the background
    this.syncMailbox(savedAccount.id).catch((err) => {
      this.logger.error(`Initial background sync failed for account ${savedAccount.email}: ${err.message}`);
    });

    return savedAccount;
  }

  /**
   * Send an email via SMTP
   */
  async sendEmail(accountId: string, payload: any): Promise<any> {
    const account = await this.accountRepository.findOne({ where: { id: accountId } });
    if (!account) {
      throw new NotFoundException(`Email account not found with ID: ${accountId}`);
    }
    return await this.smtpService.sendEmail(account, payload);
  }

  /**
   * Sync all folders and historical messages from IMAP
   */
  async syncMailbox(accountId: string): Promise<void> {
    const account = await this.accountRepository.findOne({ where: { id: accountId } });
    if (!account) {
      throw new NotFoundException(`Email account not found with ID: ${accountId}`);
    }
    await this.imapService.syncMailbox(account);
  }

  /**
   * Get all folders for an account
   */
  async getFolders(accountId: string): Promise<EmailFolder[]> {
    const account = await this.accountRepository.findOne({ where: { id: accountId } });
    if (!account) {
      throw new NotFoundException(`Email account not found with ID: ${accountId}`);
    }
    return await this.folderRepository.find({ where: { accountId } });
  }

  /**
   * Get Inbox messages for an account
   */
  async getInbox(accountId: string): Promise<EmailMessage[]> {
    const account = await this.accountRepository.findOne({ where: { id: accountId } });
    if (!account) {
      throw new NotFoundException(`Email account not found with ID: ${accountId}`);
    }

    const inboxFolder = await this.folderRepository.createQueryBuilder('folder')
      .where('folder.accountId = :accountId', { accountId })
      .andWhere('(LOWER(folder.path) = :inbox OR LOWER(folder.name) = :inbox)', { inbox: 'inbox' })
      .getOne();

    if (!inboxFolder) {
      throw new NotFoundException('Inbox folder not found for this account. Make sure to sync the mailbox.');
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
  async searchEmails(accountId: string, query: {
    subject?: string;
    sender?: string;
    recipient?: string;
    text?: string;
    fromDate?: string;
    toDate?: string;
  }): Promise<EmailMessage[]> {
    const account = await this.accountRepository.findOne({ where: { id: accountId } });
    if (!account) {
      throw new NotFoundException(`Email account not found with ID: ${accountId}`);
    }

    const qb = this.messageRepository.createQueryBuilder('message')
      .where('message.accountId = :accountId', { accountId });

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

  /**
   * Delete an account and clean up its cached data and local files
   */
  async deleteAccount(id: string): Promise<void> {
    const account = await this.accountRepository.findOne({ where: { id } });
    if (!account) {
      throw new NotFoundException(`Email account not found with ID: ${id}`);
    }

    // Clean up cached attachments on local disk
    const messages = await this.messageRepository.find({
      where: { accountId: id },
      relations: ['attachments'],
    });

    for (const msg of messages) {
      if (msg.attachments) {
        for (const att of msg.attachments) {
          try {
            if (fs.existsSync(att.storagePath)) {
              fs.unlinkSync(att.storagePath);
            }
          } catch (err) {
            this.logger.error(`Failed to delete file: ${att.storagePath} - ${err.message}`);
          }
        }
      }
    }

    // Removing the account triggers CASCADE deletes for Folders, Messages, and Attachments in DB
    await this.accountRepository.remove(account);
    this.logger.log(`Successfully deleted email account: ${account.email}`);
  }

  /**
   * Update details of an existing email account
   */
  async updateAccount(id: string, accountData: Partial<EmailAccount>): Promise<EmailAccount> {
    const account = await this.accountRepository.findOne({ where: { id } });
    if (!account) {
      throw new NotFoundException(`Email account not found with ID: ${id}`);
    }

    if (accountData.email && accountData.email !== account.email) {
      const existing = await this.accountRepository.findOne({ where: { email: accountData.email } });
      if (existing) {
        throw new BadRequestException(`An account with email ${accountData.email} already exists`);
      }
    }

    if (accountData.encryptedPassword) {
      accountData.encryptedPassword = this.cryptoService.encrypt(accountData.encryptedPassword);
    }

    for (const key of Object.keys(accountData)) {
      if (accountData[key] !== undefined) {
        account[key] = accountData[key];
      }
    }

    return await this.accountRepository.save(account);
  }

  /**
   * List all registered email accounts (excluding sensitive encryptedPassword)
   */
  async listAccounts(): Promise<EmailAccount[]> {
    return await this.accountRepository.find({
      select: [
        'id',
        'email',
        'username',
        'imapHost',
        'imapPort',
        'imapSecure',
        'smtpHost',
        'smtpPort',
        'smtpSecure',
        'lastSyncAt',
        'createdAt',
        'updatedAt',
      ],
    });
  }
}
