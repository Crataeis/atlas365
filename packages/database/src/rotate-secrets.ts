import { SecretBox } from '@atlas365/security';
import { eq, isNotNull } from 'drizzle-orm';
import type { AtlasDatabase } from './client.js';
import { aiProviders, mcpServers } from './schema.js';

export interface RotationResult {
  aiProviderKeys: number;
  mcpSecrets: number;
}

/**
 * Re-encrypts every stored secret from the old key to the new key in one transaction. Either all
 * secrets are rotated or none (a value that cannot be decrypted with the old key aborts the run).
 */
export async function rotateSecretsKey(
  db: AtlasDatabase,
  oldKey: string,
  newKey: string,
): Promise<RotationResult> {
  if (oldKey === newKey) throw new Error('The new key must differ from the old key');
  const oldBox = new SecretBox(oldKey);
  const newBox = new SecretBox(newKey);
  return db.transaction(async (tx) => {
    const result: RotationResult = { aiProviderKeys: 0, mcpSecrets: 0 };
    const providers = await tx
      .select({ id: aiProviders.id, value: aiProviders.apiKeyEncrypted })
      .from(aiProviders)
      .where(isNotNull(aiProviders.apiKeyEncrypted));
    for (const p of providers) {
      const context = `ai_providers:${p.id}:api_key`;
      const plain = oldBox.decrypt(p.value!, context);
      await tx
        .update(aiProviders)
        .set({ apiKeyEncrypted: newBox.encrypt(plain, context) })
        .where(eq(aiProviders.id, p.id));
      result.aiProviderKeys++;
    }
    const servers = await tx
      .select({ id: mcpServers.id, value: mcpServers.secretEncrypted })
      .from(mcpServers)
      .where(isNotNull(mcpServers.secretEncrypted));
    for (const s of servers) {
      const context = `mcp_servers:${s.id}:secret`;
      const plain = oldBox.decrypt(s.value!, context);
      await tx
        .update(mcpServers)
        .set({ secretEncrypted: newBox.encrypt(plain, context) })
        .where(eq(mcpServers.id, s.id));
      result.mcpSecrets++;
    }
    return result;
  });
}
