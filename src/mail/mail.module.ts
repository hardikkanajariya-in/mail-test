import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MailController } from './mail.controller.js';
import { MailService } from './services/mail.service.js';
import { ImapService } from './services/imap.service.js';
import { SmtpService } from './services/smtp.service.js';
import { CryptoService } from './services/crypto.service.js';
import { EmailAccount } from './entities/email-account.entity.js';
import { EmailFolder } from './entities/email-folder.entity.js';
import { EmailMessage } from './entities/email-message.entity.js';
import { EmailAttachment } from './entities/email-attachment.entity.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      EmailAccount,
      EmailFolder,
      EmailMessage,
      EmailAttachment,
    ]),
  ],
  controllers: [MailController],
  providers: [
    MailService,
    ImapService,
    SmtpService,
    CryptoService,
  ],
  exports: [MailService],
})
export class MailModule {}
