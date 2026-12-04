import { Request, Response, Router } from 'express';
import Ensure from '../../middle/ensured-routes.js';
import { sessionClientFromEnvironment } from '../../tools/user-session.client.js';
import { SessionError } from '../../tools/user-session.authority.js';
import TenantManager from '../database/db.tenant-manager.js';
import User from '../class/User.js';
import UserRole from '../class/UserRole.js';
import OrgHierarchy from '../class/OrgHierarchy.js';
import Groups from '../class/Groups.js';

const router = Router();
const denied = (res: Response, status: number, code: string) =>
  res.status(status).json({ success: false, error: { code, message: code } });

router.get('/projection-scope', Ensure.get(), async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const token = req.header('x-toke-user-session') || '';
    if (!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/.test(token) ||
      req.header('x-toke-integrator-session') || req.header('x-integrator-context'))
      return denied(res, 401, 'user_session_required');
    const subdomain = TenantManager.getCurrentTenant();
    if (!subdomain) return denied(res, 503, 'tenant_context_unavailable');
    const principal = await sessionClientFromEnvironment().verify(token, undefined, subdomain);
    const actor = await User._load(principal.userGuid, true);
    if (!actor?.getId() || !actor.isActive()) return denied(res, 403, 'renewal_scope_forbidden');

    const adminRh = await UserRole.hasRole(actor.getId()!, 'ADMIN-RH');
    const manager = await OrgHierarchy.hasManagerRole(actor.getId()!);
    const requestedScope = typeof req.query.scope === 'string' ? req.query.scope : undefined;
    if (requestedScope && !['ORGANIZATION', 'TEAM'].includes(requestedScope))
      return denied(res, 400, 'renewal_scope_invalid');
    if ((requestedScope === 'ORGANIZATION' && !adminRh) || (requestedScope === 'TEAM' && !manager))
      return denied(res, 403, 'renewal_scope_forbidden');
    if (!adminRh && !manager) return denied(res, 403, 'renewal_scope_forbidden');

    // An Admin-RH may also manage a team; honor the requested, server-authorized scope.
    const organizationScope = requestedScope ? requestedScope === 'ORGANIZATION' : adminRh;
    const employees = new Map<string, User>();
    const teamNames = new Map<string, Set<string>>();
    const deletedEmployeeGuids = new Set<string>();
    if (organizationScope) {
      // Include deleted tenant profiles so past Master activity can still be identified.
      for (let offset = 0; ; offset += 500) {
        if (offset >= 50000) return denied(res, 503, 'renewal_scope_incomplete');
        const page = await User._list({ deleted_at: null }, { offset, limit: 500 }) || [];
        for (const user of page) if (user.isWorkforceMember() && user.getGuid()) employees.set(String(user.getGuid()), user);
        if (page.length < 500) break;
      }
      for (let offset = 0; ; offset += 500) {
        if (offset >= 50000) return denied(res, 503, 'renewal_scope_incomplete');
        const page = await User._listDeleted({}, { offset, limit: 500 }) || [];
        for (const user of page) {
          const guid = user.getGuid();
          if (!user.isWorkforceMember() || !guid) continue;
          employees.set(String(guid), user);
          deletedEmployeeGuids.add(String(guid));
        }
        if (page.length < 500) break;
      }
    } else {
      const tree = await OrgHierarchy.getAllTeamMembers(actor.getId()!, true);
      const collect = async (node: any, managerId: number, visited = new Set<number>()): Promise<void> => {
        if (visited.has(managerId)) return;
        visited.add(managerId);
        for (const entry of node?.direct_employees ?? []) {
          const user = entry.user as User | undefined;
          const guid = user?.getGuid();
          if (!user || !guid || !user.isWorkforceMember()) continue;
          const key = String(guid);
          employees.set(key, user);
          const names = teamNames.get(key) ?? new Set<string>();
          teamNames.set(key, names);
        }
        // Read every group directly so multiple memberships are retained even though
        // OrgHierarchy's presentation map keeps only one group label per member.
        const groups = await Groups._listByManager(managerId) ?? [];
        for (const group of groups) {
          const name = group.getName()?.trim();
          if (!name) continue;
          for (const member of await group.getDirectMembers()) {
            const key = String(member.getGuid() ?? '');
            if (!key || !employees.has(key)) continue;
            const names = teamNames.get(key) ?? new Set<string>();
            names.add(name);
            teamNames.set(key, names);
          }
        }
        for (const child of node?.sub_managers ?? []) {
          const childId = child.manager?.getId();
          if (Number.isInteger(childId)) await collect(child.team, childId, visited);
        }
      };
      await collect(tree, actor.getId()!);
      // The hierarchy API is authoritative for membership; deduplicate overlaps by employee GUID.
      for (const user of tree.all_employees_flat ?? []) {
        const guid = user?.getGuid();
        if (guid && user.isWorkforceMember()) employees.set(String(guid), user);
      }
    }

    return res.json({
      success: true,
      data: {
        actor_guid: String(principal.userGuid),
        role: organizationScope ? 'ADMIN-RH' : 'MANAGER',
        scope: organizationScope ? 'ORGANIZATION' : 'TEAM',
        subdomain,
        employees: [...employees.entries()].map(([guid, user]) => ({
          guid,
          employee_code: user.getEmployeeCode() ?? null,
          first_name: user.getFirstName() ?? null,
          last_name: user.getLastName() ?? null,
          department: user.getDepartment() ?? null,
          team_names: [...(teamNames.get(guid) ?? [])],
          employee_license_guid: user.getEmployeeLicense() ?? null,
          active: user.isActive() === true,
          deleted: deletedEmployeeGuids.has(guid),
        })),
        complete: true,
      },
    });
  } catch (error) {
    if (error instanceof SessionError) return denied(res, error.status, error.code);
    console.error('[license-renewal] projection scope unavailable');
    return denied(res, 503, 'renewal_scope_unavailable');
  }
});

export default router;
