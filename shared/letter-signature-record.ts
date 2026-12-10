import { parseUtcTimestamp } from "./station-timezone";

/** Evidence already captured at acceptance; never infers a signature from pipeline status. */
export function hasRecordedLetterSignature(record: {
  letterAcceptedAt?: Date | string | null;
  letterSignerName?: string | null;
  letterSignerDocument?: string | null;
}): boolean {
  return Boolean(
    record.letterAcceptedAt
    && Number.isFinite(parseUtcTimestamp(record.letterAcceptedAt).getTime())
    && record.letterSignerName?.trim()
    && record.letterSignerDocument?.trim(),
  );
}
