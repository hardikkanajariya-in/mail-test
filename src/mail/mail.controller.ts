import { Controller, Post, Get, Delete, Body, Query, Param, Res, UseInterceptors, UploadedFiles, Logger, NotFoundException, BadRequestException } from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import * as express from 'express';
import * as fs from 'fs';
import * as path from 'path';
import { MailService } from './services/mail.service.js';
import { OutlookAuthService } from './services/outlook-auth.service.js';
import { MicrosoftGraphService } from './services/microsoft-graph.service.js';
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

  constructor(
    private readonly mailService: MailService,
    private readonly outlookAuthService: OutlookAuthService,
    private readonly graphService: MicrosoftGraphService,
  ) {}

  @Get('outlook/connect')
  async outlookConnect(@Res() res: express.Response) {
    const url = this.outlookAuthService.getAuthorizationUrl();
    this.logger.log(`Redirecting to Microsoft auth: ${url}`);
    res.redirect(url);
  }

  @Get('outlook/callback')
  async outlookCallback(
    @Query('code') code: string,
    @Query('error') error?: string,
    @Query('error_description') errorDescription?: string,
  ) {
    if (error) {
      this.logger.error(`Microsoft OAuth callback error: ${error} - ${errorDescription}`);
      throw new BadRequestException(`Microsoft OAuth error: ${errorDescription || error}`);
    }
    if (!code) {
      throw new BadRequestException('Authorization code query parameter is missing');
    }
    await this.outlookAuthService.handleCallback(code);
    return {
      message: 'Outlook account successfully connected (in-memory token cached)',
    };
  }

  @Get('outlook/status')
  getOutlookStatus() {
    return this.outlookAuthService.getStatus();
  }

  @Get('outlook/profile')
  async getOutlookProfile() {
    return await this.graphService.getProfile();
  }

  @Get('outlook/messages')
  async getOutlookMessages() {
    return await this.graphService.getMessages();
  }

  @Post('outlook/send-test')
  async sendOutlookTest(
    @Body() dto: { to: string; subject: string; body?: string },
  ) {
    if (!dto.to || !dto.subject) {
      throw new BadRequestException('to and subject fields are required');
    }
    const result = await this.graphService.sendMail({
      to: dto.to,
      subject: dto.subject,
      text: dto.body || 'This is a test email sent from the Microsoft Graph NestJS prototype.',
    });
    return {
      message: 'Test email sent successfully via Microsoft Graph API',
      result,
    };
  }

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
