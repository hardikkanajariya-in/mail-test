import { Injectable, Logger } from '@nestjs/common';
import * as nodemailer from 'nodemailer';

export interface MailAccountConfig {
  email: string;
  username: string;
  password?: string;
  imapHost: string;
  imapPort: number;
  imapSecure: boolean;
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
}

@Injectable()
export class SmtpService {
  private readonly logger = new Logger(SmtpService.name);

  constructor() {}

  /**
   * Sends an email via SMTP using nodemailer
   */
  async sendEmail(
    account: MailAccountConfig,
    payload: {
      to: string;
      cc?: string;
      bcc?: string;
      subject: string;
      text?: string;
      html?: string;
      attachments?: Array<{
        filename: string;
        content: Buffer;
        contentType?: string;
      }>;
    },
  ): Promise<any> {
    const password = account.password || '';
    
    this.logger.log(`Creating SMTP transporter for account: ${account.email} on ${account.smtpHost}:${account.smtpPort}`);

    const transporter = nodemailer.createTransport({
      host: account.smtpHost,
      port: account.smtpPort,
      secure: account.smtpSecure,
      auth: {
        user: account.username,
        pass: password,
      },
    });

    const mailOptions = {
      from: `"${account.username}" <${account.email}>`,
      to: payload.to,
      cc: payload.cc,
      bcc: payload.bcc,
      subject: payload.subject,
      text: payload.text,
      html: payload.html,
      attachments: payload.attachments?.map((att) => ({
        filename: att.filename,
        content: att.content,
        contentType: att.contentType,
      })),
    };

    try {
      this.logger.log(`Sending email to: ${payload.to}`);
      const info = await transporter.sendMail(mailOptions);
      this.logger.log(`Email sent successfully. Message-ID: ${info.messageId}`);
      return info;
    } catch (error) {
      this.logger.error(`Failed to send email: ${error.message}`, error.stack);
      throw error;
    }
  }
}
