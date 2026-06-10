export interface OutlookTokenResponse {
  token_type: string;
  scope: string;
  expires_in: number;
  ext_expires_in: number;
  access_token: string;
  refresh_token: string;
  id_token?: string;
}

export interface MicrosoftGraphUserProfile {
  id: string;
  displayName: string;
  givenName?: string;
  surname?: string;
  userPrincipalName: string;
  mail?: string;
}

export interface MicrosoftGraphMailFolder {
  id: string;
  displayName: string;
  parentFolderId?: string;
  childFolderCount?: number;
  unreadItemCount?: number;
  totalItemCount: number;
}

export interface EmailAddressDetail {
  name: string;
  address: string;
}

export interface EmailRecipient {
  emailAddress: EmailAddressDetail;
}

export interface MicrosoftGraphMessageBody {
  contentType: 'html' | 'text';
  content: string;
}

export interface MicrosoftGraphMessage {
  id: string;
  createdDateTime?: string;
  lastModifiedDateTime?: string;
  changeKey?: string;
  receivedDateTime: string;
  sentDateTime?: string;
  hasAttachments: boolean;
  internetMessageId?: string;
  subject: string;
  bodyPreview?: string;
  parentFolderId?: string;
  conversationId: string;
  isRead: boolean;
  body: MicrosoftGraphMessageBody;
  from?: EmailRecipient;
  toRecipients: EmailRecipient[];
  ccRecipients?: EmailRecipient[];
  bccRecipients?: EmailRecipient[];
  replyTo?: EmailRecipient[];
}

export interface MicrosoftGraphAttachment {
  id: string;
  name: string;
  contentType: string;
  size: number;
  isInline?: boolean;
  contentId?: string;
  contentBytes?: string; // Base64 encoded content for #microsoft.graph.fileAttachment
  '@odata.type'?: string;
}
