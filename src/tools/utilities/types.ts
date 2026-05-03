export interface ToolErrorResponse {
  success: false;
  error: string;
  response: string;
  [key: string]: unknown;
}

export interface ToolSuccessResponse<T = Record<string, unknown>> {
  success: true;
  response: string;
  data?: T;
  [key: string]: unknown;
}

export type ToolResponse<T = Record<string, unknown>> = ToolSuccessResponse<T> | ToolErrorResponse;
