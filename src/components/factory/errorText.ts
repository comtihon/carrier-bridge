export const errorText = (error: unknown): string => (error instanceof Error ? error.message : "The backend did not answer");
