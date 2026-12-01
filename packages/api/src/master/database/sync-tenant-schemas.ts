import Tenant from '../class/Tenant.js';
import TenantCacheService from '../../tools/tenant-cache.service.js';
import { migrateTenant } from '../../utils/tenant-migrations.js';

/** Only published tenants are synchronized here. Provisioning resumes unpublished tenants. */
export async function syncPublishedTenantSchemas(): Promise<void> {
  const host = process.env.DB_HOST || 'localhost';
  const port = Number(process.env.DB_PORT || '5432');
  const failures: string[] = [];
  for (const published of await TenantCacheService.publishedDatabaseIdentities()) {
    const { subdomain } = published;
    try {
      const tenant = await Tenant._load(String(published.reference), true);
      if (!tenant || tenant.getSubdomain() !== subdomain ||
          tenant.getDatabaseName() !== published.database || tenant.getDatabaseUsername() !== published.username)
        throw new Error('TENANT_MIGRATION_REGISTRY_MISMATCH');
      await migrateTenant({ host, port, database: published.database, username: published.username });
    } catch (error) {
      const message = error instanceof Error && error.message.startsWith('TENANT_MIGRATION_')
        ? error.message : 'TENANT_MIGRATION_REGISTRY_UNAVAILABLE';
      failures.push(`${subdomain}: ${message}`);
    }
  }
  if (failures.length) throw new Error(failures.join('\n'));
}
