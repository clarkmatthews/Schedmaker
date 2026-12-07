import { ActionError } from "@/lib/permissions";

/**
 * Whether an error's message was written for people. ActionError and plain
 * Error (the scheduling rule checks) are; database, type and network errors
 * are not, and could reveal internals, so they're logged instead.
 */
export function userFacingMessage(error: unknown): string | null {
  if (error instanceof ActionError) return error.message;
  if (error instanceof Error && error.constructor === Error) return error.message;
  console.error(error);
  return null;
}
