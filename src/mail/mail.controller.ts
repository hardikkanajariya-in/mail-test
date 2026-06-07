import { Controller, Post, Get, Delete, Patch, Body, Query, Param, Res, UseInterceptors, UploadedFiles, Logger, NotFoundException } from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import * as express from 'express';
import * as fs from 'fs';
import * as path from 'path';
import { MailService } from './services/mail.service.js';
import { IsEmail, IsString, IsNotEmpty, IsNumber, IsBoolean, IsUUID, IsOptional } from 'class-validator';

export class CreateAccountDto {
  @IsEmail()
  email: string;

  @IsString()
  @IsNotEmpty()
  username: string;

  @IsString()
  @IsNotEmpty()
  encryptedPassword: string;

  @IsString()
  @IsNotEmpty()
  imapHost: string;

  @IsNumber()
  imapPort: number;

  @IsBoolean()
  imapSecure: boolean;

  @IsString()
  @IsNotEmpty()
  smtpHost: string;

  @IsNumber()
  smtpPort: number;

  @IsBoolean()
  smtpSecure: boolean;
}

export class UpdateAccountDto {
  @IsEmail()
  @IsOptional()
  email?: string;

  @IsString()
  @IsOptional()
  username?: string;

  @IsString()
  @IsOptional()
  encryptedPassword?: string;

  @IsString()
  @IsOptional()
  imapHost?: string;

  @IsNumber()
  @IsOptional()
  imapPort?: number;

  @IsBoolean()
  @IsOptional()
  imapSecure?: boolean;

  @IsString()
  @IsOptional()
  smtpHost?: string;

  @IsNumber()
  @IsOptional()
  smtpPort?: number;

  @IsBoolean()
  @IsOptional()
  smtpSecure?: boolean;
}

export class SendEmailDto {
  @IsUUID()
  accountId: string;

  @IsString()
  @IsNotEmpty()
  to: string;

  @IsString()
  @IsOptional()
  cc?: string;

  @IsString()
  @IsOptional()
  bcc?: string;

  @IsString()
  @IsNotEmpty()
  subject: string;

  @IsString()
  @IsOptional()
  text?: string;

  @IsString()
  @IsOptional()
  html?: string;
}

export class SyncMailboxDto {
  @IsUUID()
  accountId: string;
}

@Controller('mail')
export class MailController {
  private readonly logger = new Logger(MailController.name);

  constructor(private readonly mailService: MailService) {}

  @Post('accounts')
  async createAccount(@Body() dto: CreateAccountDto) {
    this.logger.log(`Registering account: ${dto.email}`);
    const account = await this.mailService.createAccount(dto);
    return {
      message: 'Account added successfully. Historical sync has been initiated in the background.',
      account: {
        id: account.id,
        email: account.email,
        username: account.username,
        imapHost: account.imapHost,
        smtpHost: account.smtpHost,
        createdAt: account.createdAt,
      },
    };
  }

  @Get('accounts')
  async listAccounts() {
    this.logger.log('Received request to list all email accounts');
    return await this.mailService.listAccounts();
  }

  @Patch('accounts/:id')
  async updateAccount(
    @Param('id') id: string,
    @Body() dto: UpdateAccountDto,
  ) {
    this.logger.log(`Received request to update account ID: ${id}`);
    const updatedAccount = await this.mailService.updateAccount(id, dto);
    return {
      message: 'Account updated successfully.',
      account: {
        id: updatedAccount.id,
        email: updatedAccount.email,
        username: updatedAccount.username,
        imapHost: updatedAccount.imapHost,
        smtpHost: updatedAccount.smtpHost,
        createdAt: updatedAccount.createdAt,
        updatedAt: updatedAccount.updatedAt,
      },
    };
  }

  @Post('send')
  @UseInterceptors(FilesInterceptor('attachments'))
  async sendEmail(
    @UploadedFiles() files: any[],
    @Body() dto: SendEmailDto,
  ) {
    this.logger.log(`Sending email to ${dto.to} from account ${dto.accountId}`);
    
    const attachments = files?.map((f) => ({
      filename: f.originalname,
      content: f.buffer,
      contentType: f.mimetype,
    }));

    const result = await this.mailService.sendEmail(dto.accountId, {
      ...dto,
      attachments,
    });

    return {
      message: 'Email sent successfully',
      response: result,
    };
  }

  @Post('sync')
  async syncMailbox(@Body() dto: SyncMailboxDto) {
    this.logger.log(`Forcing mailbox sync for account ${dto.accountId}`);
    await this.mailService.syncMailbox(dto.accountId);
    return {
      message: 'Mailbox synchronized successfully.',
    };
  }

  @Get('folders')
  async getFolders(@Query('accountId') accountId: string) {
    if (!accountId) {
      throw new NotFoundException('accountId query parameter is required');
    }
    return await this.mailService.getFolders(accountId);
  }

  @Get('inbox')
  async getInbox(@Query('accountId') accountId: string) {
    if (!accountId) {
      throw new NotFoundException('accountId query parameter is required');
    }
    return await this.mailService.getInbox(accountId);
  }

  @Get('folder/:folderId')
  async getFolderMessages(@Param('folderId') folderId: string) {
    return await this.mailService.getFolderMessages(folderId);
  }

  @Get('search')
  async searchEmails(
    @Query('accountId') accountId: string,
    @Query('subject') subject?: string,
    @Query('sender') sender?: string,
    @Query('recipient') recipient?: string,
    @Query('text') text?: string,
    @Query('fromDate') fromDate?: string,
    @Query('toDate') toDate?: string,
  ) {
    if (!accountId) {
      throw new NotFoundException('accountId query parameter is required');
    }
    return await this.mailService.searchEmails(accountId, {
      subject,
      sender,
      recipient,
      text,
      fromDate,
      toDate,
    });
  }

  @Get(':id')
  async getEmail(@Param('id') id: string) {
    return await this.mailService.getEmail(id);
  }

  @Get(':id/attachments')
  async getEmailAttachments(@Param('id') id: string) {
    return await this.mailService.getAttachments(id);
  }

  @Get('attachment/:attachmentId/download')
  async downloadAttachment(
    @Param('attachmentId') attachmentId: string,
    @Res() res: express.Response,
  ) {
    const attachment = await this.mailService.downloadAttachment(attachmentId);
    const absolutePath = path.resolve(attachment.storagePath);

    if (!fs.existsSync(absolutePath)) {
      this.logger.error(`Attachment file not found on disk at: ${absolutePath}`);
      throw new NotFoundException('Attachment file not found on disk');
    }

    res.download(absolutePath, attachment.filename);
  }

  @Delete('accounts/:id')
  async deleteAccount(@Param('id') id: string) {
    this.logger.log(`Received request to delete account ID: ${id}`);
    await this.mailService.deleteAccount(id);
    return {
      message: 'Email account and all associated folders, messages, and attachment cache have been successfully removed.',
    };
  }
}
