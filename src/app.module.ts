import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MailModule } from './mail/mail.module';
import { EmailAccount } from './mail/entities/email-account.entity';
import { EmailFolder } from './mail/entities/email-folder.entity';
import { EmailMessage } from './mail/entities/email-message.entity';
import { EmailAttachment } from './mail/entities/email-attachment.entity';

@Module({
  imports: [
    TypeOrmModule.forRoot({
      type: 'postgres',
      host: process.env.DB_HOST || 'localhost',
      port: parseInt(process.env.DB_PORT, 10) || 5432,
      username: process.env.DB_USERNAME || 'postgres',
      password: process.env.DB_PASSWORD || 'postgres',
      database: process.env.DB_DATABASE || 'mail_client',
      entities: [EmailAccount, EmailFolder, EmailMessage, EmailAttachment],
      synchronize: true, // Automatically synchronize schema in development
    }),
    MailModule,
  ],
})
export class AppModule {}
