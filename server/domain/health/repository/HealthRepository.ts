import type { Db } from 'mongodb';

export async function pingDatabase(db: Db): Promise<void> {
  await db.command({ ping: 1 });
}
