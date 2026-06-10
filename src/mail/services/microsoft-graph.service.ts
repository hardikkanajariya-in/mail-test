import { Injectable, Logger, BadRequestException, UnauthorizedException, InternalServerErrorException } from '@nestjs/common';
import { OutlookAuthService } from './outlook-auth.service.js';

@Injectable()
export class MicrosoftGraphService {
  private readonly logger = new Logger(MicrosoftGraphService.name);

  constructor(private readonly authService: OutlookAuthService) {}

  /**
   * Helper to perform authenticated HTTP requests to Microsoft Graph API
   */
  private async performRequest(
    endpoint: string,
    method: 'GET' | 'POST' | 'DELETE' = 'GET',
    body?: any,
  ): Promise<any> {
    const accessToken = await this.authService.getValidToken();
    const url = `https://graph.microsoft.com/v1.0/${endpoint.replace(/^\//, '')}`;
    
    // Debug logging
    this.logger.log(`[DEBUG] Token exists: ${!!accessToken}`);
    this.logger.log(`[DEBUG] Token length: ${accessToken ? accessToken.length : 0}`);
    this.logger.log(`[DEBUG] Graph URL: ${method} ${url}`);

    const headers: Record<string, string> = {
      Authorization: `Bearer ${accessToken}`,
    };

    if (body) {
      headers['Content-Type'] = 'application/json';
    }

    try {
      const response = await fetch(url, {
        method,
        headers,
        body: body ? JSON.stringify(body) : undefined,
      });

      // Debug logging
      this.logger.log(`[DEBUG] Graph response status: ${response.status}`);

      if (!response.ok) {
        const errorText = await response.text();
        this.logger.error(`Microsoft Graph API error (${response.status}) on ${method} ${endpoint}: ${errorText}`);
        
        let errorJson: any;
        try {
          errorJson = JSON.parse(errorText);
        } catch {
          // Ignore parse errors
        }

        const message = errorJson?.error?.message || `Graph API error: ${response.statusText}`;

        if (response.status === 401 || response.status === 403) {
          throw new UnauthorizedException(`Authentication Error: ${message}`);
        } else {
          throw new BadRequestException(`Microsoft Graph error: ${message}`);
        }
      }

      if (response.status === 204 || response.status === 202) {
        return null;
      }

      return await response.json();
    } catch (error) {
      if (error instanceof UnauthorizedException || error instanceof BadRequestException) {
        throw error;
      }
      this.logger.error(`Failed to execute request to Microsoft Graph: ${error.message}`, error.stack);
      throw new InternalServerErrorException(`Network error while reaching Microsoft Graph: ${error.message}`);
    }
  }

  /**
   * Retrieves the authenticated user's profile
   */
  async getProfile(): Promise<any> {
    this.logger.log('Fetching Microsoft user profile...');
    return await this.performRequest('/me');
  }

  /**
   * Retrieves the 10 most recent messages from the inbox
   */
  async getMessages(): Promise<any[]> {
    this.logger.log('Fetching messages from Outlook inbox...');
    const response = await this.performRequest('/me/messages?$top=10&$select=id,subject,bodyPreview,from,toRecipients,receivedDateTime,isRead');
    return response.value || [];
  }

  /**
   * Sends an email via Microsoft Graph API
   */
  async sendMail(payload: {
    to: string;
    subject: string;
    text?: string;
    html?: string;
  }): Promise<any> {
    this.logger.log(`Sending mail via Microsoft Graph to: ${payload.to}`);

    const toRecipients = payload.to.split(',').map((emailStr) => ({
      emailAddress: { address: emailStr.trim() },
    }));

    const message = {
      subject: payload.subject,
      body: {
        contentType: payload.html ? 'html' : 'text',
        content: payload.html || payload.text || '',
      },
      toRecipients,
    };

    const requestBody = {
      message,
      saveToSentItems: 'true',
    };

    return await this.performRequest('/me/sendMail', 'POST', requestBody);
  }
}
