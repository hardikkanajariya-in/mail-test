import { Injectable, Logger, UnauthorizedException, BadRequestException } from '@nestjs/common';
import { OutlookConfigService } from './outlook-config.service.js';
import { OutlookTokenResponse } from '../dtos/outlook.dto.js';

@Injectable()
export class OutlookAuthService {
  private readonly logger = new Logger(OutlookAuthService.name);

  // In-memory token storage (singleton/service-level playground memory)
  private accessToken: string = '';
  private refreshToken: string = process.env.AZURE_REFRESH_TOKEN || '';
  private expiresAt: Date | null = null;

  private readonly scopes = [
    'offline_access',
    'openid',
    'profile',
    'User.Read',
    'Mail.Read',
    'Mail.ReadWrite',
    'Mail.Send',
  ].join(' ');

  constructor(private readonly configService: OutlookConfigService) {}

  /**
   * Generates the Microsoft OAuth2 authorization URL
   */
  getAuthorizationUrl(): string {
    const clientId = this.configService.clientId;
    const redirectUri = encodeURIComponent(this.configService.redirectUri);
    const tenantId = this.configService.tenantId;

    return `https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/authorize?client_id=${clientId}&response_type=code&redirect_uri=${redirectUri}&response_mode=query&scope=${encodeURIComponent(this.scopes)}`;
  }

  /**
   * Exchanges authorization code for Microsoft Graph tokens and stores them in memory
   */
  async handleCallback(code: string): Promise<{ success: boolean }> {
    this.logger.log('Exchanging authorization code for tokens (in-memory mode)...');
    
    const tokenData = await this.exchangeCode(code);
    
    const expiry = new Date();
    expiry.setSeconds(expiry.getSeconds() + tokenData.expires_in);

    this.accessToken = tokenData.access_token;
    this.refreshToken = tokenData.refresh_token;
    this.expiresAt = expiry;

    this.logger.log('Tokens successfully updated in memory');
    this.logger.log(`[DEBUG] New Refresh Token: ${tokenData.refresh_token}`);
    return { success: true };
  }

  /**
   * Retrieves a valid access token. Refreshes if expired or expiring within 5 minutes.
   */
  async getValidToken(): Promise<string> {
    if (!this.refreshToken) {
      throw new UnauthorizedException('Outlook account is not connected. Please connect via /mail/outlook/connect');
    }

    const now = new Date();
    // Refresh 5 minutes before actual expiry, or if access token is not yet loaded/obtained
    const refreshThreshold = new Date(now.getTime() + 5 * 60 * 1000);

    if (!this.accessToken || (this.expiresAt && this.expiresAt <= refreshThreshold)) {
      this.logger.log('Access token is missing or expiring soon. Refreshing token...');
      return await this.refreshAccessToken();
    }

    return this.accessToken;
  }

  /**
   * Gets the current connection status
   */
  getStatus() {
    const now = new Date();
    const isTokenActive = !!this.accessToken && !!this.expiresAt && this.expiresAt > now;
    
    return {
      connected: !!this.refreshToken,
      hasAccessToken: isTokenActive,
    };
  }

  /**
   * Exchanges code for tokens via Microsoft Entra token endpoint
   */
  private async exchangeCode(code: string): Promise<OutlookTokenResponse> {
    const tenantId = this.configService.tenantId;
    const clientId = this.configService.clientId;
    const clientSecret = this.configService.clientSecret;
    const redirectUri = this.configService.redirectUri;

    const url = `https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/token`;
    const bodyParams = new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      code: code,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
      scope: this.scopes,
    });

    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: bodyParams.toString(),
    });

    if (!response.ok) {
      const errText = await response.text();
      this.logger.error(`Failed to exchange authorization code: ${errText}`);
      throw new BadRequestException(`OAuth exchange failed: ${errText}`);
    }

    return await response.json();
  }

  /**
   * Perform the token refresh using the stored refresh token
   */
  private async refreshAccessToken(): Promise<string> {
    const tenantId = this.configService.tenantId;
    const clientId = this.configService.clientId;
    const clientSecret = this.configService.clientSecret;

    const url = `https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/token`;
    const bodyParams = new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      grant_type: 'refresh_token',
      refresh_token: this.refreshToken,
      scope: this.scopes,
    });

    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: bodyParams.toString(),
      });

      if (!response.ok) {
        const errText = await response.text();
        this.logger.error(`Token refresh failed: ${errText}`);
        throw new UnauthorizedException(`Failed to refresh token: ${errText}`);
      }

      const tokenData: OutlookTokenResponse = await response.json();
      
      const expiry = new Date();
      expiry.setSeconds(expiry.getSeconds() + tokenData.expires_in);

      this.accessToken = tokenData.access_token;
      if (tokenData.refresh_token) {
        this.refreshToken = tokenData.refresh_token;
        this.logger.log(`[DEBUG] New Refresh Token: ${tokenData.refresh_token}`);
      }
      this.expiresAt = expiry;

      this.logger.log('Successfully refreshed access token in memory');
      return this.accessToken;
    } catch (error) {
      this.logger.error(`Error during token refresh: ${error.message}`);
      throw new UnauthorizedException('Authentication refresh failed');
    }
  }
}
