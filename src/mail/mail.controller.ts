import { Controller, Post, Get, Delete, Body, Query, Param, Res, UseInterceptors, UploadedFiles, Logger, NotFoundException } from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import * as express from 'express';
import * as fs from 'fs';
import * as path from 'path';
import { MailService } from './services/mail.service.js';
import { IsEmail, IsString, IsNotEmpty, IsOptional } from 'class-validator';

export class SendEmailDto {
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

@Controller('mail')
export class MailController {
  private readonly logger = new Logger(MailController.name);

  constructor(private readonly mailService: MailService) {}

  @Post('send')
  @UseInterceptors(FilesInterceptor('attachments'))
  async sendEmail(
    @UploadedFiles() files: any[],
    @Body() dto: SendEmailDto,
  ) {
    this.logger.log(`Sending email to ${dto.to}`);
    
    const attachments = files?.map((f) => ({
      filename: f.originalname,
      content: f.buffer,
      contentType: f.mimetype,
    }));

    const result = await this.mailService.sendEmail({
      ...dto,
      attachments,
    });

    return {
      message: 'Email sent successfully',
      response: result,
    };
  }

  @Post('sync')
  async syncMailbox() {
    this.logger.log('Forcing mailbox sync');
    await this.mailService.syncMailbox();
    return {
      message: 'Mailbox synchronized successfully.',
    };
  }

  @Get('folders')
  async getFolders() {
    return await this.mailService.getFolders();
  }

  @Get('inbox')
  async getInbox() {
    return await this.mailService.getInbox();
  }

  @Get('folder/:folderId')
  async getFolderMessages(@Param('folderId') folderId: string) {
    return await this.mailService.getFolderMessages(folderId);
  }

  @Get('search')
  async searchEmails(
    @Query('subject') subject?: string,
    @Query('sender') sender?: string,
    @Query('recipient') recipient?: string,
    @Query('text') text?: string,
    @Query('fromDate') fromDate?: string,
    @Query('toDate') toDate?: string,
  ) {
    return await this.mailService.searchEmails({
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
}
