'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth';
import { FullPageLoader } from '@/components/ui';

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const { user, loading, memberships } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (loading) return;
    if (!user) {
      router.replace('/login?next=/dashboard');
      return;
    }
    if (memberships.length === 0) {
      router.replace('/my-tickets');
    }
  }, [user, loading, memberships, router]);

  if (loading || !user || memberships.length === 0) {
    return (
      <div className="min-h-screen bg-surface">
        <FullPageLoader label="Loading your workspace..." />
      </div>
    );
  }

  return <>{children}</>;
}
