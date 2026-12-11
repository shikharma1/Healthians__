'use client';

import React from 'react';
import { ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import Link from 'next/link';
import { cn } from '@/lib/utils';
import { Button } from '@healthians/ui';
import { Avatar } from '@healthians/ui';
import { Separator } from '@healthians/ui';
import { Badge } from '@healthians/ui';
import { LayoutDashboard, Users, FileText, Settings, LogOut, Menu, X } from 'lucide-react';
import { NotificationBell } from '@/components/NotificationBell';

const providerNavigation = [
  { name: 'Dashboard', href: '/provider', icon: LayoutDashboard },
  { name: 'Patients', href: '/provider/patients', icon: Users },
  { name: 'Clinical Orders', href: '/provider/orders', icon: FileText },
  { name: 'Settings', href: '/provider/settings', icon: Settings },
];

interface ProviderLayoutProps {
  children: ReactNode;
  provider?: { name: string; email: string; avatar?: string; specialization?: string };
  onLogout?: () => void;
}

export function ProviderLayout({ children, provider, onLogout }: ProviderLayoutProps) {
  const pathname = usePathname();
  const [sidebarOpen, setSidebarOpen] = React.useState(false);

  return (
    <div className="min-h-screen bg-background-primary">
      {sidebarOpen && (
        <div className="fixed inset-0 z-40 bg-black/50 lg:hidden" onClick={() => setSidebarOpen(false)} aria-hidden="true" />
      )}

      <aside className={cn('fixed top-0 left-0 z-50 h-screen w-64 bg-surface-primary border-r border-border-primary transition-transform duration-fast lg:translate-x-0', sidebarOpen ? 'translate-x-0' : '-translate-x-full')} aria-label="Provider navigation">
        <div className="flex h-full flex-col">
          <div className="flex h-16 items-center justify-between px-6 border-b border-border-primary">
            <Link href="/provider" className="flex items-center gap-2">
              <span className="text-xl font-bold text-text-primary">Healthians</span>
              <Badge variant="secondary" className="text-xs">Provider</Badge>
            </Link>
            <button className="lg:hidden p-2 rounded-md hover:bg-surface-tertiary" onClick={() => setSidebarOpen(false)} aria-label="Close sidebar"><X className="h-5 w-5" /></button>
          </div>

          <nav className="flex-1 space-y-1 p-4 overflow-y-auto" aria-label="Provider navigation">
            {providerNavigation.map((item) => {
              const isActive = pathname === item.href || pathname.startsWith(item.href + '/');
              const Icon = item.icon;
              return (
                <Link key={item.name} href={item.href} className={cn('flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors', isActive ? 'bg-primary text-primary-foreground' : 'text-text-secondary hover:bg-surface-tertiary hover:text-text-primary')} aria-current={isActive ? 'page' : undefined}>
                  <Icon className="h-5 w-5 flex-shrink-0" aria-hidden="true" />
                  {item.name}
                </Link>
              );
            })}
          </nav>

          <div className="border-t border-border-primary p-4">
            {provider && (
              <div className="flex items-center gap-3 mb-4">
                <Avatar src={provider.avatar} fallback={provider.name} size="md" />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-text-primary truncate">Dr. {provider.name}</p>
                  <p className="text-xs text-text-tertiary truncate">{provider.specialization || 'General Practice'}</p>
                </div>
              </div>
            )}
            <Separator className="my-4" />
            <button onClick={onLogout} className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-text-secondary hover:bg-surface-tertiary hover:text-text-primary transition-colors">
              <LogOut className="h-5 w-5" /> Sign Out
            </button>
          </div>
        </div>
      </aside>

      <div className="lg:pl-64">
        <header className="sticky top-0 z-30 flex h-16 items-center gap-4 border-b border-border-primary bg-background-primary/80 px-4 backdrop-blur-sm lg:px-6">
          <button className="lg:hidden p-2 rounded-md hover:bg-surface-tertiary" onClick={() => setSidebarOpen(true)} aria-label="Open menu" aria-expanded={sidebarOpen}><Menu className="h-5 w-5" /></button>
          <div className="flex-1" />
          <div className="flex items-center gap-4">
            <NotificationBell />
            {provider && <div className="flex items-center gap-3"><Avatar src={provider.avatar} fallback={provider.name} size="sm" /></div>}
          </div>
        </header>
        <main className="p-4 lg:p-6" role="main">{children}</main>
      </div>
    </div>
  );
}