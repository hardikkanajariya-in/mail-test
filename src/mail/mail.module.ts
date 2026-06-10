import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MailController } from './mail.controller.js';
import { MailService } from './services/mail.service.js';
import { ImapService } from './services/imap.service.js';
import { SmtpService } from './services/smtp.service.js';
import { EmailFolder } from './entities/email-folder.entity.js';
import { EmailMessage } from './entities/email-message.entity.js';
import { EmailAttachment } from './entities/email-attachment.entity.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([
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
  ],
  exports: [MailService],
})
export class MailModule {}
