import { Injectable, BadRequestException } from '@nestjs/common';

@Injectable()
export class OutlookConfigService {
  /**
   * Retrieves AZURE_CLIENT_ID and throws if missing
   */
  get clientId(): string {
    const val = process.env.AZURE_CLIENT_ID;
    if (!val) {
      throw new BadRequestException('Configuration Error: AZURE_CLIENT_ID is missing in environment variables');
    }
    return val;
  }

  /**
   * Retrieves AZURE_CLIENT_SECRET and throws if missing
   */
  get clientSecret(): string {
    const val = process.env.AZURE_CLIENT_SECRET;
    if (!val) {
      throw new BadRequestException('Configuration Error: AZURE_CLIENT_SECRET is missing in environment variables');
    }
    return val;
  }

  /**
   * Retrieves AZURE_TENANT_ID and throws if missing
   */
  get tenantId(): string {
    const val = process.env.AZURE_TENANT_ID;
    if (!val) {
      throw new BadRequestException('Configuration Error: AZURE_TENANT_ID is missing in environment variables');
    }
    return val;
  }

  /**
   * Retrieves AZURE_REDIRECT_URI and throws if missing
   */
  get redirectUri(): string {
    const val = process.env.AZURE_REDIRECT_URI;
    if (!val) {
      throw new BadRequestException('Configuration Error: AZURE_REDIRECT_URI is missing in environment variables');
    }
    return val;
  }
}
