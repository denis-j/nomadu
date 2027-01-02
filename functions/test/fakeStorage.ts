/**
 * Stand-in for `firebase-admin/storage`: remembers what was deleted, so a
 * test can check that sharing ends with the files gone too.
 */

const deleted: string[] = [];
const files = new Map<string, string>();

/** A file in the bucket, uploaded at that time. */
export function __storageFile(name: string, timeCreated: string): void {
  files.set(name, timeCreated);
}

export function __storageDeleted(): string[] {
  return [...deleted];
}

export function __storageReset(): void {
  deleted.length = 0;
  files.clear();
}

const bucket = {
  async getFiles({ prefix }: { prefix: string }) {
    return [[...files].filter(([name]) => name.startsWith(prefix)).map(([name, timeCreated]) => ({ name, metadata: { timeCreated } }))];
  },
  async deleteFiles(options: { prefix: string }): Promise<void> {
    deleted.push(`${options.prefix}*`);
  },
  file(path: string) {
    return {
      async delete(): Promise<void> {
        files.delete(path);
        deleted.push(path);
      },
    };
  },
};

export function getStorage() {
  return { bucket: () => bucket };
}
