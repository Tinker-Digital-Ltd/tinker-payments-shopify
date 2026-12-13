export interface Result {
  status: number;
  body?: Record<string, unknown>;
  location?: string;
}

export const json = (status: number, body: Record<string, unknown> = {}): Result => ({ status, body });
