import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MailController } from './mail.controller';
import { MailService } from './services/mail.service';
import { ImapService } from './services/imap.service';
import { SmtpService } from './services/smtp.service';
import { CryptoService } from './services/crypto.service';
import { EmailAccount } from './entities/email-account.entity';
import { EmailFolder } from './entities/email-folder.entity';
import { EmailMessage } from './entities/email-message.entity';
import { EmailAttachment } from './entities/email-attachment.entity';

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
