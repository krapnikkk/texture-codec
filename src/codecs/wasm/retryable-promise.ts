export function getRetryablePromise<T>(
  read: () => Promise<T> | null,
  write: (value: Promise<T> | null) => void,
  load: () => Promise<T>
): Promise<T> {
  const existing = read();
  if (existing) {
    return existing;
  }

  const attempt = Promise.resolve()
    .then(load)
    .catch((error: unknown) => {
      if (read() === attempt) {
        write(null);
      }
      throw error;
    });
  write(attempt);
  return attempt;
}
