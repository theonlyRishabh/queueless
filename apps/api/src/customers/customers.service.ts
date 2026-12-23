import { Injectable } from '@nestjs/common';
import { Prisma } from '@queueless/database';
import type { CustomerDto, Paginated } from '@queueless/shared';
import { allowedBranchIds, assertBranchInScope, type RequestOrg } from '../common/request.types';
import { DatabaseService } from '../core/database.service';

@Injectable()
export class CustomersService {
  constructor(private readonly db: DatabaseService) {}

  async listCustomers(
    org: RequestOrg,
    query: { page: number; pageSize: number; search?: string; branchId?: string },
  ): Promise<Paginated<CustomerDto>> {
    const scope = allowedBranchIds(org);
    if (query.branchId) assertBranchInScope(scope, query.branchId);
    return this.db.withTenant(org.organizationId, async (tx) => {
      const search = query.search?.trim();
      const branchFilter = query.branchId ?? (scope !== null ? { in: scope } : undefined);
      const where: Prisma.CustomerProfileWhereInput = {
        organizationId: org.organizationId,
        ...(search
          ? {
              OR: [
                { name: { contains: search, mode: 'insensitive' } },
                { phone: { contains: search } },
                { email: { contains: search, mode: 'insensitive' } },
              ],
            }
          : {}),
        ...(branchFilter !== undefined ? { tokens: { some: { branchId: branchFilter } } } : {}),
      };
      const [total, rows] = await Promise.all([
        tx.customerProfile.count({ where }),
        tx.customerProfile.findMany({
          where,
          orderBy: [{ lastVisitAt: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }],
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
        }),
      ]);
      return {
        items: rows.map((c) => ({
          id: c.id,
          name: c.name,
          phone: c.phone,
          email: c.email,
          totalVisits: c.totalVisits,
          lastVisitAt: c.lastVisitAt ? c.lastVisitAt.toISOString() : null,
          createdAt: c.createdAt.toISOString(),
        })),
        total,
        page: query.page,
        pageSize: query.pageSize,
        totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
      };
    });
  }
}
