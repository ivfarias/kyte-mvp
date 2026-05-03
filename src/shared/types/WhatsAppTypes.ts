export interface WhatsAppMessage {
  id: string;
  text?: { body: string };
  image?: { id: string; mime_type?: string; sha256?: string; caption?: string };
  audio?: { id: string; mime_type?: string; sha256?: string; caption?: string };
  voice?: { id: string; mime_type?: string; sha256?: string; caption?: string };
  document?: { id: string; mime_type?: string; sha256?: string; caption?: string; filename?: string };
  from: string;
  type: string;
  timestamp?: number;
}

export interface MessageResponse {
  answer: string;
  matches?: any[];
  apiResults?: any[];
  language: string;
  queued?: boolean;
}

export interface MessagePayload {
  messaging_product: 'whatsapp';
  to: string;
  type: 'text' | 'template';
  text?: { body: string };
  template?: any;
}

export interface WhatsAppConfig {
  phoneNumberId: string;
  accessToken: string;
  baseUrl: string;
  graphApiVersion: string;
} 
