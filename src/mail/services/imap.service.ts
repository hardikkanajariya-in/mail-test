import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ImapFlow } from 'imapflow';
import * as fs from 'fs';
import * as path from 'path';
import { EmailAccount } from '../entities/email-account.entity.js';
import { EmailFolder } from '../entities/email-folder.entity.js';
import { EmailMessage } from '../entities/email-message.entity.js';
import { EmailAttachment } from '../entities/email-attachment.entity.js';
import { CryptoService } from './crypto.service.js';

@Injectable()
export class ImapService {
  private readonly logger = new Logger(ImapService.name);
  private readonly uploadDir: string;

  constructor(
    private readonly cryptoService: CryptoService,
    @InjectRepository(EmailAccount)
    private readonly accountRepository: Repository<EmailAccount>,
    @InjectRepository(EmailFolder)
    private readonly folderRepository: Repository<EmailFolder>,
    @InjectRepository(EmailMessage)
    private readonly messageRepository: Repository<EmailMessage>,
    @InjectRepository(EmailAttachment)
    private readonly attachmentRepository: Repository<EmailAttachment>,
  ) {
    this.uploadDir = process.env.ATTACHMENT_DIR || './uploads/attachments';
    if (!fs.existsSync(this.uploadDir)) {
      fs.mkdirSync(this.uploadDir, { recursive: true });
    }
  }

  /**
   * Connect to IMAP server using ImapFlow
   */
  async connect(account: EmailAccount): Promise<ImapFlow> {
    const password = this.cryptoService.decrypt(account.encryptedPassword);
    
    this.logger.log(`Connecting to IMAP for ${account.email} on ${account.imapHost}:${account.imapPort}`);

    const client = new ImapFlow({
      host: account.imapHost,
      port: account.imapPort,
      secure: account.imapSecure,
      auth: {
        user: account.username,
        pass: password,
      },
      logger: false,
    });

    await client.connect();
    return client;
  }

  /**
   * Retrieves all folders from IMAP server
   */
  async getFolders(account: EmailAccount): Promise<any[]> {
    const client = await this.connect(account);
    try {
      const folders = await client.list();
      return folders.map((f) => ({
        name: f.name,
        path: f.path,
        flags: f.flags,
      }));
    } catch (error) {
      this.logger.error(`Failed listing folders for ${account.email}: ${error.message}`);
      throw error;
    } finally {
      await client.logout();
    }
  }

  /**
   * Fetches messages from folder path
   */
  async fetchFolderMessages(account: EmailAccount, folderPath: string): Promise<any[]> {
    const client = await this.connect(account);
    try {
      const lock = await client.getMailboxLock(folderPath);
      try {
        if (!client.mailbox || client.mailbox.exists === 0) {
          return [];
        }

        const messages: any[] = [];
        for await (const msg of client.fetch('1:*', {
          uid: true,
          flags: true,
          envelope: true,
          internalDate: true,
          bodyStructure: true,
        })) {
          messages.push(this.normalizeMessage(msg));
        }
        return messages;
      } finally {
        lock.release();
      }
    } catch (error) {
      this.logger.error(`Failed fetching messages in folder ${folderPath}: ${error.message}`);
      throw error;
    } finally {
      await client.logout();
    }
  }

  /**
   * Fetches detailed message by UID (including text/html bodies)
   */
  async fetchEmail(account: EmailAccount, uid: number, folderPath: string): Promise<any> {
    const client = await this.connect(account);
    try {
      const lock = await client.getMailboxLock(folderPath);
      try {
        const msg = await client.fetchOne(`${uid}`, {
          uid: true,
          flags: true,
          envelope: true,
          internalDate: true,
          bodyStructure: true,
        }, { uid: true });

        if (!msg) {
          return null;
        }

        const normalized = this.normalizeMessage(msg);

        // Fetch text/html parts
        const bodyParts: string[] = [];
        if (normalized.textPartId) bodyParts.push(normalized.textPartId);
        if (normalized.htmlPartId) bodyParts.push(normalized.htmlPartId);

        if (bodyParts.length > 0) {
          const bodyMsg = await client.fetchOne(`${uid}`, {
            bodyParts,
          }, { uid: true });

          if (bodyMsg && bodyMsg.bodyParts) {
            if (normalized.textPartId) {
              const buf = bodyMsg.bodyParts.get(normalized.textPartId);
              normalized.bodyText = buf ? buf.toString('utf8') : '';
            }
            if (normalized.htmlPartId) {
              const buf = bodyMsg.bodyParts.get(normalized.htmlPartId);
              normalized.bodyHtml = buf ? buf.toString('utf8') : '';
            }
          }
        }

        return normalized;
      } finally {
        lock.release();
      }
    } catch (error) {
      this.logger.error(`Failed fetching email UID ${uid} in ${folderPath}: ${error.message}`);
      throw error;
    } finally {
      await client.logout();
    }
  }

  /**
   * Syncs a single folder (Inbox, Sent, Drafts, Archive, Junk, Trash)
   */
  async syncFolder(account: EmailAccount, folder: EmailFolder): Promise<void> {
    this.logger.log(`Syncing folder: ${folder.name} (${folder.path}) for account: ${account.email}`);
    const client = await this.connect(account);
    try {
      const lock = await client.getMailboxLock(folder.path);
      try {
        const totalExists = client.mailbox ? client.mailbox.exists : 0;
        
        // Update folder totalMessages count in database
        folder.totalMessages = totalExists;
        await this.folderRepository.save(folder);

        if (totalExists === 0) {
          // If empty folder, clean any local messages and return
          const localMessages = await this.messageRepository.find({ where: { folderId: folder.id } });
          if (localMessages.length > 0) {
            await this.messageRepository.remove(localMessages);
          }
          return;
        }

        // 1. Fetch UIDs and flags of all messages on server
        const serverMessagesMap = new Map<number, Set<string>>();
        for await (const msg of client.fetch('1:*', { uid: true, flags: true })) {
          serverMessagesMap.set(msg.uid, msg.flags!);
        }

        // 2. Fetch all messages in DB for this folder
        const dbMessages = await this.messageRepository.find({
          where: { folderId: folder.id },
          select: ['id', 'uid', 'isRead', 'isFlagged'],
        });
        const dbMessagesMap = new Map<number, EmailMessage>();
        dbMessages.forEach((msg) => dbMessagesMap.set(msg.uid, msg));

        // 3. Detect changes (deletions, updates, additions)
        const uidsToDelete: string[] = [];
        const messagesToUpdate: EmailMessage[] = [];
        const uidsToImport: number[] = [];

        // Check for deletions and updates
        for (const dbMsg of dbMessages) {
          if (!serverMessagesMap.has(dbMsg.uid)) {
            // Deleted on server
            uidsToDelete.push(dbMsg.id);
          } else {
            // Exists on server, check if read/flagged state changed
            const serverFlags = serverMessagesMap.get(dbMsg.uid) || new Set<string>();
            const serverIsRead = serverFlags.has('\\Seen');
            const serverIsFlagged = serverFlags.has('\\Flagged');

            if (dbMsg.isRead !== serverIsRead || dbMsg.isFlagged !== serverIsFlagged) {
              dbMsg.isRead = serverIsRead;
              dbMsg.isFlagged = serverIsFlagged;
              messagesToUpdate.push(dbMsg);
            }
          }
        }

        // Check for additions
        for (const serverUid of serverMessagesMap.keys()) {
          if (!dbMessagesMap.has(serverUid)) {
            uidsToImport.push(serverUid);
          }
        }

        // 4. Execute updates & deletions
        if (uidsToDelete.length > 0) {
          this.logger.log(`Deleting ${uidsToDelete.length} locally orphaned messages for folder ${folder.name}`);
          await this.messageRepository.delete(uidsToDelete);
        }

        if (messagesToUpdate.length > 0) {
          this.logger.log(`Updating read/flagged flags on ${messagesToUpdate.length} messages for folder ${folder.name}`);
          await this.messageRepository.save(messagesToUpdate);
        }

        // 5. Import new messages (ordered by UID ascending)
        if (uidsToImport.length > 0) {
          this.logger.log(`Importing ${uidsToImport.length} new messages for folder ${folder.name}`);
          // Sort to import in correct order
          uidsToImport.sort((a, b) => a - b);

          for (const uid of uidsToImport) {
            try {
              // Fetch structure and metadata
              const msgDetails = await client.fetchOne(`${uid}`, {
                uid: true,
                flags: true,
                envelope: true,
                internalDate: true,
                bodyStructure: true,
              }, { uid: true });

              if (!msgDetails) continue;

              const normalized = this.normalizeMessage(msgDetails);

              // Fetch body content
              const bodyParts: string[] = [];
              if (normalized.textPartId) bodyParts.push(normalized.textPartId);
              if (normalized.htmlPartId) bodyParts.push(normalized.htmlPartId);

              if (bodyParts.length > 0) {
                const bodyMsg = await client.fetchOne(`${uid}`, {
                  bodyParts,
                }, { uid: true });

                if (bodyMsg && bodyMsg.bodyParts) {
                  if (normalized.textPartId) {
                    const buf = bodyMsg.bodyParts.get(normalized.textPartId);
                    normalized.bodyText = buf ? buf.toString('utf8') : '';
                  }
                  if (normalized.htmlPartId) {
                    const buf = bodyMsg.bodyParts.get(normalized.htmlPartId);
                    normalized.bodyHtml = buf ? buf.toString('utf8') : '';
                  }
                }
              }

              // Create message in database
              const messageEntity = new EmailMessage();
              messageEntity.accountId = account.id;
              messageEntity.folderId = folder.id;
              messageEntity.uid = normalized.uid;
              messageEntity.messageId = normalized.messageId;
              messageEntity.threadId = normalized.threadId;
              messageEntity.subject = normalized.subject;
              messageEntity.fromAddress = normalized.fromAddress;
              messageEntity.toAddress = normalized.toAddress;
              messageEntity.ccAddress = normalized.ccAddress;
              messageEntity.bccAddress = normalized.bccAddress;
              messageEntity.replyTo = normalized.replyTo;
              messageEntity.bodyText = normalized.bodyText;
              messageEntity.bodyHtml = normalized.bodyHtml;
              messageEntity.hasAttachments = normalized.attachments.length > 0;
              messageEntity.attachmentCount = normalized.attachments.length;
              messageEntity.isRead = normalized.isRead;
              messageEntity.isFlagged = normalized.isFlagged;
              messageEntity.receivedAt = normalized.receivedAt;

              const savedMessage = await this.messageRepository.save(messageEntity);

              // Download and save attachments
              if (normalized.attachments.length > 0) {
                for (const attPart of normalized.attachments) {
                  try {
                    const fileId = Math.random().toString(36).substring(2, 15); // unique token for filename
                    const storageFilename = `${fileId}-${attPart.filename.replace(/[^a-zA-Z0-9.\-_]/g, '_')}`;
                    const storagePath = path.join(this.uploadDir, storageFilename);

                    // Download attachment stream from IMAP server
                    const downloadObj = await client.download(`${uid}`, attPart.part, { uid: true });
                    const attachmentStream = downloadObj.content;
                    
                    // Write file
                    const writeStream = fs.createWriteStream(storagePath);
                    await new Promise<void>((resolve, reject) => {
                      attachmentStream.pipe(writeStream);
                      attachmentStream.on('error', (err) => reject(err));
                      writeStream.on('error', (err) => reject(err));
                      writeStream.on('finish', () => resolve());
                    });

                    // Save attachment metadata
                    const attachmentEntity = new EmailAttachment();
                    attachmentEntity.emailId = savedMessage.id;
                    attachmentEntity.filename = attPart.filename;
                    attachmentEntity.contentType = attPart.contentType;
                    attachmentEntity.size = attPart.size;
                    attachmentEntity.storagePath = storagePath;
                    attachmentEntity.contentId = attPart.contentId;

                    await this.attachmentRepository.save(attachmentEntity);
                  } catch (attError) {
                    this.logger.error(`Failed to save attachment ${attPart.filename} for email UID ${uid}: ${attError.message}`);
                  }
                }
              }
            } catch (msgError) {
              this.logger.error(`Failed to import email UID ${uid} from folder ${folder.name}: ${msgError.message}`);
            }
          }
        }
      } finally {
        lock.release();
      }
    } catch (error) {
      this.logger.error(`Failed syncing folder ${folder.name}: ${error.message}`);
      throw error;
    } finally {
      await client.logout();
    }
  }

  /**
   * Syncs the entire mailbox: discovers folders, saves folders, syncs target historical folders
   */
  async syncMailbox(account: EmailAccount): Promise<void> {
    this.logger.log(`Starting full mailbox synchronization for account: ${account.email}`);
    
    // Discover folders
    const discoveredFolders = await this.getFolders(account);

    // Save/Sync folders in database
    const savedFolders: EmailFolder[] = [];
    for (const df of discoveredFolders) {
      let folder = await this.folderRepository.findOne({
        where: { accountId: account.id, path: df.path },
      });

      if (!folder) {
        folder = new EmailFolder();
        folder.accountId = account.id;
        folder.path = df.path;
      }
      
      folder.name = df.name;
      const savedFolder = await this.folderRepository.save(folder);
      savedFolders.push(savedFolder);
    }

    // Identify folders for sync (Inbox, Sent, Drafts, Archive, Junk, Trash)
    for (const folder of savedFolders) {
      const flags = discoveredFolders.find(f => f.path === folder.path)?.flags || new Set<string>();
      const role = this.classifyFolder(folder.path, flags);
      if (role !== 'other') {
        try {
          await this.syncFolder(account, folder);
        } catch (syncErr) {
          this.logger.error(`Error during sync of folder ${folder.name} (${folder.path}): ${syncErr.message}`);
        }
      }
    }

    // Update last sync time
    account.lastSyncAt = new Date();
    await this.accountRepository.save(account);
    this.logger.log(`Mailbox sync completed for account: ${account.email}`);
  }

  /**
   * Downloads a specific attachment part from IMAP as Buffer
   */
  async downloadAttachment(
    account: EmailAccount,
    uid: number,
    partId: string,
    folderPath: string,
  ): Promise<Buffer> {
    const client = await this.connect(account);
    try {
      const lock = await client.getMailboxLock(folderPath);
      try {
        const downloadObj = await client.download(`${uid}`, partId, { uid: true });
        const stream = downloadObj.content;
        return await new Promise<Buffer>((resolve, reject) => {
          const chunks: Buffer[] = [];
          stream.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
          stream.on('error', (err) => reject(err));
          stream.on('end', () => resolve(Buffer.concat(chunks)));
        });
      } finally {
        lock.release();
      }
    } catch (error) {
      this.logger.error(`Failed to download attachment UID ${uid} part ${partId} in ${folderPath}: ${error.message}`);
      throw error;
    } finally {
      await client.logout();
    }
  }

  // --- Helper Methods ---

  private classifyFolder(pathName: string, flags: Set<string>): 'inbox' | 'sent' | 'drafts' | 'archive' | 'junk' | 'trash' | 'other' {
    const upperPath = pathName.toUpperCase();
    
    if (flags.has('\\Inbox') || upperPath === 'INBOX') return 'inbox';
    if (flags.has('\\Sent') || flags.has('\\SentMail') || ['SENT', 'SENT ITEMS', 'SENT MESSAGES', 'SENT MAIL'].some(k => upperPath.includes(k))) return 'sent';
    if (flags.has('\\Drafts') || ['DRAFTS', 'DRAFT'].some(k => upperPath.includes(k))) return 'drafts';
    if (flags.has('\\Archive') || flags.has('\\All') || ['ARCHIVE', 'ARCHIVES', 'ALL MAIL'].some(k => upperPath.includes(k))) return 'archive';
    if (flags.has('\\Junk') || flags.has('\\Spam') || ['JUNK', 'SPAM', 'BULK', 'JUNK EMAIL', 'JUNK E-MAIL'].some(k => upperPath.includes(k))) return 'junk';
    if (flags.has('\\Trash') || ['TRASH', 'DELETED', 'DELETED ITEMS', 'BIN'].some(k => upperPath.includes(k))) return 'trash';

    return 'other';
  }

  private normalizeMessage(msg: any): any {
    const envelope = msg.envelope || {};
    
    const fromAddress = this.formatAddresses(envelope.from);
    const toAddress = this.formatAddresses(envelope.to);
    const ccAddress = this.formatAddresses(envelope.cc);
    const bccAddress = this.formatAddresses(envelope.bcc);
    const replyTo = this.formatAddresses(envelope.replyTo);

    const receivedAt = envelope.date || msg.internalDate || new Date();

    const parts: any[] = [];
    this.traverseParts(msg.bodyStructure, (part) => {
      parts.push(part);
    });

    const textPart = parts.find((p) => p.type === 'text/plain' && p.disposition !== 'attachment');
    const htmlPart = parts.find((p) => p.type === 'text/html' && p.disposition !== 'attachment');

    const textPartId = textPart ? textPart.part : null;
    const htmlPartId = htmlPart ? htmlPart.part : null;

    const attachmentParts = parts.filter((p) => {
      if (!p.part) return false;
      if (p.type && p.type.startsWith('multipart/')) return false;

      const hasFilename = p.dispositionParameters?.filename || p.parameters?.name || p.parameters?.filename;
      const isAttachment = p.disposition === 'attachment' || p.disposition === 'inline';

      return !!(hasFilename || (isAttachment && p.type !== 'text/plain' && p.type !== 'text/html'));
    }).map((p) => ({
      part: p.part,
      filename: p.dispositionParameters?.filename || p.parameters?.name || p.parameters?.filename || 'unnamed_attachment',
      contentType: p.type || 'application/octet-stream',
      size: p.size || 0,
      contentId: p.cid ? p.cid.replace(/[<>]/g, '') : null,
    }));

    return {
      uid: msg.uid,
      messageId: envelope.messageId || null,
      threadId: envelope.messageId || null, // default threadId to messageId
      subject: envelope.subject || '',
      fromAddress,
      toAddress,
      ccAddress: ccAddress || null,
      bccAddress: bccAddress || null,
      replyTo: replyTo || null,
      isRead: msg.flags ? msg.flags.has('\\Seen') : false,
      isFlagged: msg.flags ? msg.flags.has('\\Flagged') : false,
      receivedAt,
      textPartId,
      htmlPartId,
      attachments: attachmentParts,
      bodyText: '',
      bodyHtml: '',
    };
  }

  private formatAddresses(addresses: any[]): string {
    if (!addresses || !Array.isArray(addresses)) return '';
    return addresses
      .map((addr) => {
        if (!addr.address) return '';
        return addr.name ? `"${addr.name}" <${addr.address}>` : addr.address;
      })
      .filter(Boolean)
      .join(', ');
  }

  private traverseParts(part: any, callback: (p: any) => void) {
    if (!part) return;
    callback(part);
    if (part.childNodes && Array.isArray(part.childNodes)) {
      part.childNodes.forEach((child) => this.traverseParts(child, callback));
    }
  }
}
